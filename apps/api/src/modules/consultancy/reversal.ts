import { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { lockStudentPayments } from "../payments/registration-fee.js";
import { findConsultancyStudent, type ConsultancyUser } from "./access.js";
import { countsAsPaid } from "./cheques.js";
import { indiaToday, readFeeTotals, rupees } from "./fees.js";
import { notifyPaymentChange } from "./notices.js";
import { receiptNo } from "./payments.js";

export const reversalSchema = z
  .object({
    reason: z.string().trim().min(1).max(500),
    /** Created once per opened form, so a double click is saved only once. */
    requestId: z.string().uuid(),
  })
  .strict();

/**
 * Corrects a wrong payment or concession. The entry stays and a reversal line is added, so nothing is ever deleted.
 * Setting `reversedAt` gives the UTR of a payment back. The receipt number is not used again.
 */
export const reverseEntry = (user: ConsultancyUser, studentId: string, entryId: string, { reason, requestId }: z.infer<typeof reversalSchema>) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    await findConsultancyStudent(tx, user, studentId);
    await lockStudentPayments(tx, organizationId, studentId);

    const entry = await tx.consultancyEntry.findFirst({
      where: { id: entryId, studentId, organizationId, type: { in: ["PAYMENT", "CONCESSION"] } },
      select: { type: true, amount: true, receiptNumber: true, chequeStatus: true, reversedAt: true, reversal: { select: { requestId: true } } },
    });
    if (!entry) throw new ApiError(404, "NOT_FOUND", "This entry was not found. Refresh the statement and try again.");
    if (entry.reversedAt) {
      if (entry.reversal?.requestId === requestId) return readFeeTotals(tx, organizationId, studentId);
      throw new ApiError(409, "ALREADY_REVERSED", "This entry is already reversed. Refresh the statement to see it.");
    }
    if (entry.chequeStatus === "BOUNCED")
      throw new ApiError(409, "CHEQUE_BOUNCED", "This cheque bounced and never counted as paid, so there is nothing to reverse.");
    if ((await findConsultancyStudent(tx, user, studentId)).cancelledAt)
      throw new ApiError(409, "REGISTRATION_CANCELLED", "This registration is cancelled, so its entries cannot be reversed.");

    const isPayment = entry.type === "PAYMENT", receipt = entry.receiptNumber === null ? null : receiptNo(entry.receiptNumber);
    const { id: reversalId } = await tx.consultancyEntry.create({
      data: {
        organizationId,
        studentId,
        type: "REVERSAL",
        entryDate: new Date(indiaToday()),
        particulars: `Reversal of ${receipt ?? "concession"}`,
        amount: entry.amount,
        narration: reason,
        reversesEntryId: entryId,
        requestId,
        createdById: userId,
      },
      select: { id: true },
    });
    await tx.consultancyEntry.update({ where: { id: entryId, organizationId }, data: { reversedAt: new Date() }, select: { id: true } });
    const counted = countsAsPaid(entry.chequeStatus);
    if (counted) await tx.consultancyAccount.update({
      where: { studentId_organizationId: { studentId, organizationId } },
      data: isPayment ? { paidTotal: { decrement: entry.amount } } : { concessionTotal: { decrement: entry.amount } },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: userId,
        action: isPayment ? "consultancy.payment_reversed" : "consultancy.concession_reversed",
        recordType: "Student",
        recordId: studentId,
        // The reason is on the statement.
        metadata: { entryId, reversalId, amount: entry.amount.toFixed(2), ...(receipt ? { receiptNo: receipt } : {}) },
      },
    });
    const totals = await readFeeTotals(tx, organizationId, studentId);
    const reversed = `${isPayment ? `${counted ? "payment" : "pending cheque"} ${receipt}` : "concession"} of ${rupees(entry.amount)} was reversed.`, due = `${rupees(totals.dues!)} is due now.`;
    // The reason is a note between staff, so the student is not told it.
    await notifyPaymentChange(tx, organizationId, studentId, "consultancy.payment_reversed", { forStudent: `Your ${reversed} ${due}`, forStaff: `${reversed} Reason: ${reason} ${due}` });
    return totals;
  }).catch((error: unknown) => {
    // The lock comes first, so only a form that was already used for another entry gets here.
    if ((error as { code?: string }).code === "P2002")
      throw new ApiError(409, "REQUEST_ALREADY_USED", "This form was already used. Close it, open it again and save.");
    throw error;
  });

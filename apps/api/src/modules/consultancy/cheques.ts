import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { lockStudentPayments } from "../payments/registration-fee.js";
import { findConsultancyStudent, type ConsultancyUser } from "./access.js";
import { readFeeTotals, rupees } from "./fees.js";
import { notifyPaymentChange } from "./notices.js";
import { receiptNo } from "./payments.js";

export const chequeStatusSchema = z.object({ status: z.enum(["CLEARED", "BOUNCED"]) }).strict();
const NAMES = { PENDING: "pending", CLEARED: "cleared", BOUNCED: "bounced" } as const;

/** Whether an entry's money counts. Entries of other modes, and cheques saved before the statuses existed, always do. */
export const countsAsPaid = (chequeStatus: keyof typeof NAMES | null) => chequeStatus === null || chequeStatus === "CLEARED";

/**
 * Banks are typed by hand, so "HDFC" and "HDFC Bank" would pass as two banks. For the same student the number alone
 * is enough. Two students at two banks may really have the same number.
 */
export const isChequeUsed = async (tx: Prisma.TransactionClient, organizationId: string, studentId: string, number: string, bank: string) =>
  Boolean((await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "ConsultancyEntry"
    WHERE "organizationId" = ${organizationId} AND "chequeNumber" = ${number} AND "reversedAt" IS NULL AND "chequeStatus" <> 'BOUNCED'
      AND ("studentId" = ${studentId}
        OR lower(regexp_replace("chequeBank", '[^[:alnum:]]', '', 'g')) = lower(regexp_replace(${bank}, '[^[:alnum:]]', '', 'g')))
    LIMIT 1`).length);

/** The bank's answer to a pending cheque. The dues go down only when it is cleared. A wrong answer is corrected by a reversal or a new entry. */
export const setChequeStatus = (user: ConsultancyUser, studentId: string, entryId: string, status: "CLEARED" | "BOUNCED") =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    await findConsultancyStudent(tx, user, studentId);
    await lockStudentPayments(tx, organizationId, studentId);
    const entry = await tx.consultancyEntry.findFirst({
      where: { id: entryId, studentId, organizationId, type: "PAYMENT", chequeStatus: { not: null } },
      select: { amount: true, receiptNumber: true, chequeNumber: true, chequeStatus: true, reversedAt: true },
    });
    if (!entry) throw new ApiError(404, "NOT_FOUND", "This cheque was not found. Refresh the statement and try again.");
    if (entry.reversedAt) throw new ApiError(409, "ALREADY_REVERSED", "This cheque entry is reversed, so its status cannot change.");
    if (entry.chequeStatus === status) return readFeeTotals(tx, organizationId, studentId);
    if (entry.chequeStatus !== "PENDING")
      throw new ApiError(409, "CHEQUE_ALREADY_DECIDED", `This cheque is already marked as ${NAMES[entry.chequeStatus!]}. ${entry.chequeStatus === "CLEARED" ? "Reverse the entry if that was wrong." : "Add the payment again if that was wrong."}`);
    if ((await findConsultancyStudent(tx, user, studentId)).cancelledAt)
      throw new ApiError(409, "REGISTRATION_CANCELLED", "This registration is cancelled, so its cheques cannot be changed.");

    const cleared = status === "CLEARED", receipt = receiptNo(entry.receiptNumber!);
    const { dues } = await readFeeTotals(tx, organizationId, studentId);
    // Only a registration payment approved meanwhile can take the place of the cheque.
    if (cleared && entry.amount.greaterThan(dues!))
      throw new ApiError(409, "AMOUNT_ABOVE_DUES", `Only ${rupees(dues!)} is due now, which is less than this cheque. Correct the total fee or reverse a wrong entry first.`);

    await tx.consultancyEntry.update({
      where: { id: entryId, organizationId },
      data: { chequeStatus: status, chequeStatusAt: new Date(), chequeStatusById: userId },
      select: { id: true },
    });
    if (cleared)
      await tx.consultancyAccount.update({
        where: { studentId_organizationId: { studentId, organizationId } },
        data: { paidTotal: { increment: entry.amount } },
      });
    await tx.auditLog.create({
      data: {
        organizationId, actorUserId: userId, action: `consultancy.cheque_${NAMES[status]}`, recordType: "Student", recordId: studentId,
        metadata: { entryId, receiptNo: receipt, amount: entry.amount.toFixed(2) },
      },
    });
    const totals = await readFeeTotals(tx, organizationId, studentId);
    const result = cleared
      ? `cheque ${entry.chequeNumber} of ${rupees(entry.amount)} is cleared (${receipt}). ${rupees(totals.dues!)} is due now.`
      : `cheque ${entry.chequeNumber} of ${rupees(entry.amount)} bounced (${receipt}), so it does not count as paid. ${rupees(totals.dues!)} is due.`;
    await notifyPaymentChange(tx, organizationId, studentId, `consultancy.cheque_${NAMES[status] as "cleared" | "bounced"}`, { forStudent: `Your ${result}`, forStaff: result });
    return totals;
  });

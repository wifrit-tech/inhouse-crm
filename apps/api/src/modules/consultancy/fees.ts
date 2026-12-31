import { istDay } from "@crm/shared";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { lockStudentPayments, readSettledExtra } from "../payments/registration-fee.js";
import { findConsultancyStudent, type ConsultancyUser } from "./access.js";

type Tx = Prisma.TransactionClient;
const ZERO = new Prisma.Decimal(0);

/** Amounts travel as text, so no digit is lost. */
export const amount = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/);
export const totalFeeSchema = z
  .object({
    totalFee: amount.refine((value) => Number(value) > 0),
    /** The total the form was opened with, or null. Stops one person from overwriting another's change. */
    currentTotalFee: amount.nullable(),
    note: z.string().trim().max(500).optional(),
    /** Created once per opened form, so a double click is saved only once. */
    requestId: z.string().uuid(),
  })
  .strict();
export const remarkSchema = z
  .object({ remark: z.string().trim().min(1).max(1000) })
  .strict();

export const rupees = (value: Prisma.Decimal) =>
  `₹${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Today in India, as YYYY-MM-DD. */
export const indiaToday = () => istDay(new Date());

/**
 * What the student owes. The verified registration payment is read from Payment and never copied, so it cannot be
 * counted twice. Refunds of money above the registration fee are taken off it. Dues can be negative when a registration payment is verified after everything was already paid.
 */
export const readFeeTotals = async (
  tx: Tx,
  organizationId: string,
  studentId: string,
) => {
  const account = await tx.consultancyAccount.findFirst({
    where: { studentId, organizationId },
    select: { totalFee: true, paidTotal: true, concessionTotal: true },
  });
  const { refunded } = await readSettledExtra(tx, organizationId, studentId);
  const registration = (
    await tx.payment.findMany({
      where: {
        organizationId,
        studentId,
        stage: "REGISTRATION",
        status: "VERIFIED",
      },
      select: { amount: true, amountPaid: true },
    })
  ).reduce(
    (sum, payment) => sum.plus(payment.amountPaid ?? payment.amount),
    ZERO,
  ).minus(refunded);
  const paid = account?.paidTotal ?? ZERO,
    concession = account?.concessionTotal ?? ZERO;
  const cheques = await tx.consultancyEntry.aggregate({
    where: { organizationId, studentId, chequeStatus: "PENDING", reversedAt: null },
    _sum: { amount: true },
  });
  return {
    totalFee: account?.totalFee ?? null,
    /** After refunds. */
    registration,
    paid,
    concession,
    dues: account
      ? account.totalFee.minus(registration).minus(paid).minus(concession)
      : null,
    /** Received but not cleared. Still part of the dues, and nobody may collect it a second time. */
    chequesPending: cheques._sum.amount ?? ZERO,
  };
};

export const getStudentFee = (user: ConsultancyUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    await findConsultancyStudent(tx, user, studentId);
    return readFeeTotals(tx, user.organizationId, studentId);
  });

/** Adds or changes the total consultancy fee. Every change is a line in the student's history. */
export const setTotalFee = (
  user: ConsultancyUser,
  studentId: string,
  input: z.infer<typeof totalFeeSchema>,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    await findConsultancyStudent(tx, user, studentId);
    // Shared with proof uploads, payment links and cancellation, so the totals cannot change meanwhile.
    await lockStudentPayments(tx, organizationId, studentId);

    const repeated = await tx.consultancyEntry.findFirst({
      where: { organizationId, requestId: input.requestId, type: "FEE" },
      select: { studentId: true },
    });
    if (repeated?.studentId === studentId)
      return readFeeTotals(tx, organizationId, studentId);
    if (repeated)
      throw new ApiError(
        409,
        "REQUEST_ALREADY_USED",
        "This form was already used. Close it, open it again and save.",
      );

    const student = await findConsultancyStudent(tx, user, studentId);
    if (student.cancelledAt)
      throw new ApiError(
        409,
        "REGISTRATION_CANCELLED",
        "This registration is cancelled, so its fee cannot be changed.",
      );
    const before = await readFeeTotals(tx, organizationId, studentId);
    if (before.totalFee === null && !student.registrationCompletedAt)
      throw new ApiError(
        409,
        "REGISTRATION_NOT_COMPLETE",
        "This student's registration fee is not complete yet. Add the total fee after it is paid in full.",
      );
    const known =
      input.currentTotalFee === null
        ? null
        : new Prisma.Decimal(input.currentTotalFee);
    if (
      known === null
        ? before.totalFee !== null
        : !before.totalFee?.equals(known)
    )
      throw new ApiError(
        409,
        "FEE_CHANGED",
        "Someone else changed this fee. Close the form, check the new amount and try again.",
      );
    const totalFee = new Prisma.Decimal(input.totalFee);
    if (before.totalFee?.equals(totalFee))
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "This is already the total fee. Enter a different amount.",
      );
    const settled = before.registration
      .plus(before.paid)
      .plus(before.concession)
      .plus(before.chequesPending);
    if (totalFee.lessThan(settled))
      throw new ApiError(
        409,
        "FEE_BELOW_RECEIVED",
        `The total fee cannot be less than ${rupees(settled)}, which is already received, given as concession or waiting as a cheque.`,
      );

    await tx.consultancyAccount.upsert({
      where: { studentId_organizationId: { studentId, organizationId } },
      create: { studentId, organizationId, totalFee },
      update: { totalFee },
    });
    await tx.consultancyEntry.create({
      data: {
        organizationId,
        studentId,
        type: "FEE",
        entryDate: new Date(indiaToday()),
        particulars: before.totalFee ? "Total fee changed" : "Total fee added",
        amount: totalFee.minus(before.totalFee ?? ZERO),
        narration: input.note || null,
        requestId: input.requestId,
        createdById: userId,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: userId,
        action: before.totalFee
          ? "consultancy.fee_changed"
          : "consultancy.fee_added",
        recordType: "Student",
        recordId: studentId,
        metadata: {
          from: before.totalFee?.toFixed(2) ?? null,
          to: totalFee.toFixed(2),
        },
      },
    });
    return readFeeTotals(tx, organizationId, studentId);
  });

export const listRemarks = (user: ConsultancyUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    await findConsultancyStudent(tx, user, studentId);
    const rows = await tx.consultancyRemark.findMany({
      where: { organizationId: user.organizationId, studentId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
      select: {
        id: true,
        remark: true,
        createdAt: true,
        createdBy: { select: { name: true } },
      },
    });
    return rows.map(({ createdBy, ...row }) => ({
      ...row,
      author: createdBy.name,
    }));
  });

export const addRemark = (
  user: ConsultancyUser,
  studentId: string,
  remark: string,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    await findConsultancyStudent(tx, user, studentId);
    const { id } = await tx.consultancyRemark.create({
      data: { organizationId, studentId, remark, createdById: userId },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: userId,
        action: "consultancy.remark_added",
        recordType: "Student",
        recordId: studentId,
        metadata: { remarkId: id },
      },
    });
    return { id };
  });

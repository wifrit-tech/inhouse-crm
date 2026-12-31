import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { inRupees, lockStudentPayments, openForReceipt, readRegistrationFee, toPublicFee } from "../payments/registration-fee.js";
import { findDecisionLookup, SENT_BY_STUDENT, verifyPayment } from "../payments/service.js";
import { readPaymentRows } from "../student/payments-page.js";
import type { ConsultancyUser } from "./access.js";
import { amount, readFeeTotals } from "./fees.js";
import { receiptNo } from "./payments.js";
import { findConsultancyUtr, findOtherRegistrationUtr, isUtrInRefund, lockUtr } from "./utr.js";

type Tx = Prisma.TransactionClient;
/** `isAdmin`: the Organization Admin sees every receipt and decides none. */
export type ReceiptUser = Pick<ConsultancyUser, "organizationId" | "userId" | "ownOnly"> & { isAdmin: boolean };

const search = z.string().trim().max(100).optional();
export const receiptListSchema = z
  .object({
    search,
    status: z.enum(["PENDING", "VERIFIED", "REJECTED"]).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const receiptSummarySchema = z.object({ search }).strict();

const reason = z.string().trim().max(500).optional();
export const receiptDecisionSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("VERIFIED"),
    amountPaid: amount.refine((value) => Number(value) > 0),
    utr: z.string().trim().min(1).max(100),
    /** Staff saw this money in the bank statement. Needed, with a reason, above the registration fee. */
    moneyArrived: z.boolean().default(false),
    reason,
  }).strict(),
  z.object({ decision: z.literal("REJECTED"), reason: z.string().trim().min(1).max(500) }).strict(),
  /** Accounts already entered this payment, so the receipt is closed and no money is added. */
  z.object({ decision: z.literal("RECORDED"), reason }).strict(),
]);

const receiptSelect = {
  id: true, studentId: true, stage: true, amount: true, amountPaid: true, utr: true, paidOn: true, createdAt: true, status: true, remarks: true, rejectionReason: true, verifiedAt: true,
  student: { select: { fullName: true, registrationId: true, cancelledAt: true, lead: { select: { assignedTo: { select: { name: true } } } } } },
  proofs: { orderBy: { uploadedAt: "desc" }, take: 1, select: { uploadedAt: true } },
  verifiedBy: { select: { name: true } },
  paymentAttempt: { select: { account: { select: { name: true } } } },
} satisfies Prisma.PaymentSelect;

const toReceipt = (row: Prisma.PaymentGetPayload<{ select: typeof receiptSelect }>) => ({
  id: row.id,
  studentId: row.studentId,
  fullName: row.student.fullName,
  registrationId: row.student.registrationId,
  counsellor: row.student.lead?.assignedTo?.name ?? null,
  isCancelled: Boolean(row.student.cancelledAt),
  amount: Number(row.amount),
  /** What staff verified. It can differ from what the student entered. */
  verifiedAmount: row.status === "VERIFIED" ? Number(row.amountPaid ?? row.amount) : null,
  utr: row.utr,
  paidOn: row.paidOn,
  submittedAt: row.proofs[0]?.uploadedAt ?? row.createdAt,
  /** The receiving account the student was given. Empty when the receipt was sent without the Payment section. */
  paidTo: row.paymentAttempt?.account.name ?? null,
  /** RECORDED: verified, but the money was already entered by Accounts. */
  status: row.status === "VERIFIED" && row.stage === "REMAINING" ? ("RECORDED" as const) : row.status,
  reason: row.rejectionReason ?? row.remarks,
  decidedBy: row.verifiedBy?.name ?? null,
  decidedAt: row.verifiedAt,
});

const scope = ({ organizationId, userId, ownOnly }: ReceiptUser): Prisma.PaymentWhereInput => ({
  organizationId,
  ...SENT_BY_STUDENT,
  ...(ownOnly ? { student: { lead: { assignedToId: userId } } } : {}),
});
const listWhere = (user: ReceiptUser, text: string | undefined): Prisma.PaymentWhereInput => {
  if (!text) return scope(user);
  const contains = { contains: text, mode: "insensitive" as const };
  return { AND: [scope(user), { OR: [{ utr: contains }, { student: { OR: [{ fullName: contains }, { registrationId: contains }, { phone: contains }] } }] }] };
};

export const listReceipts = (user: ReceiptUser, { search: text, status, page, pageSize }: z.infer<typeof receiptListSchema>) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const where = { AND: [listWhere(user, text), status ? { status } : {}] };
    const total = await tx.payment.count({ where });
    const rows = await tx.payment.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize, select: receiptSelect });
    return { rows: rows.map(toReceipt), total };
  });

export const receiptSummary = (user: ReceiptUser, { search: text }: z.infer<typeof receiptSummarySchema>) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const groups = await tx.payment.groupBy({ by: ["status"], where: listWhere(user, text), _count: { _all: true }, _sum: { amount: true } });
    const of = (status: string) => {
      const group = groups.find((item) => item.status === status);
      return { count: group?._count._all ?? 0, amount: Number(group?._sum.amount ?? 0) };
    };
    return { pending: of("PENDING"), verified: of("VERIFIED"), rejected: of("REJECTED") };
  });

/** A receipt this person may not see is reported as missing. */
const findReceipt = async (tx: Tx, user: ReceiptUser, paymentId: string) => {
  const row = await tx.payment.findFirst({ where: { ...scope(user), id: paymentId }, select: { ...receiptSelect, proofFileKey: true } });
  if (!row) throw new ApiError(404, "NOT_FOUND", "This receipt was not found. Refresh the list and try again.");
  return row;
};
type ReceiptRow = Awaited<ReturnType<typeof findReceipt>>;

/**
 * The payment Accounts already entered for this receipt: same UTR, student and amount. Only older Remaining Fee receipts
 * can have one, because newer receipts and consultancy payments refuse each other's UTR.
 */
const findRecorded = async (tx: Tx, organizationId: string, row: ReceiptRow) => {
  if (row.stage !== "REMAINING" || !row.utr) return null;
  const entry = await findConsultancyUtr(tx, organizationId, row.utr);
  return entry?.studentId === row.studentId && row.amount.equals(entry.amount) ? entry : null;
};

const findUtrWarning = async (tx: Tx, organizationId: string, row: ReceiptRow) => {
  if (!row.utr) return null;
  const entry = await findConsultancyUtr(tx, organizationId, row.utr);
  if (entry)
    return entry.studentId === row.studentId
      ? `This UTR is already on this student's payment ${receiptNo(entry.receiptNumber)}, but with ${inRupees(entry.amount)}. Check which amount is right.`
      : "This UTR is already used for a payment of another student.";
  if (await isUtrInRefund(tx, organizationId, row.utr)) return "This UTR belongs to a refund that was paid to a student, not to a payment.";
  const other = await findOtherRegistrationUtr(tx, organizationId, row.utr, row.id);
  if (!other) return null;
  return `This UTR is also on another ${other.status === "VERIFIED" ? "verified payment" : "receipt that is waiting"} of ${other.studentId === row.studentId ? "this" : "another"} student.`;
};

/** One receipt with everything staff need to decide it. */
export const getReceipt = (user: ReceiptUser, paymentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const row = await findReceipt(tx, user, paymentId), isPending = row.status === "PENDING";
    const fee = await readRegistrationFee(tx, organizationId, row.studentId);
    const full = await readFeeTotals(tx, organizationId, row.studentId);
    const recorded = isPending ? await findRecorded(tx, organizationId, row) : null;
    return {
      ...toReceipt(row),
      canDecide: isPending && !user.isAdmin,
      registration: toPublicFee(fee),
      /** What can be verified without going above the registration fee. */
      openAmount: isPending ? Number(openForReceipt(fee, row)) : null,
      fullFee: full.totalFee && full.dues && { total: Number(full.totalFee), due: Number(full.dues) },
      recordedAs: recorded && receiptNo(recorded.receiptNumber),
      utrWarning: isPending && !recorded ? await findUtrWarning(tx, organizationId, row) : null,
      otherPayments: (await readPaymentRows(tx, organizationId, row.studentId))
        .filter(({ id }) => id !== row.id)
        .map(({ id, date, amount: value, mode, reference, receiptNo: number, status, isRepeat }) => ({ id, date, amount: value, mode, reference, receiptNo: number, status, isRepeat })),
    };
  });

/** The stored location is for the server only and must never be sent to the browser. */
export const findReceiptFile = (user: ReceiptUser, paymentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => (await findReceipt(tx, user, paymentId)).proofFileKey);

const closeRecordedReceipt = (user: ReceiptUser, paymentId: string, note: string | undefined) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    const { studentId } = await findReceipt(tx, user, paymentId);
    // A reversal takes the same lock, so the entry cannot be taken back meanwhile.
    await lockStudentPayments(tx, organizationId, studentId);
    const row = await findReceipt(tx, user, paymentId);
    if (row.status !== "PENDING") throw new ApiError(409, "PAYMENT_ALREADY_REVIEWED", "This receipt has already been checked.");
    if (row.utr) await lockUtr(tx, organizationId, row.utr);
    const entry = await findRecorded(tx, organizationId, row);
    if (!entry)
      throw new ApiError(409, "NOT_RECORDED", "No payment of this student has the same UTR and amount, so this receipt cannot be closed as already recorded. Refresh the page.");
    const number = receiptNo(entry.receiptNumber), remarks = [`Already recorded as ${number}.`, note].filter(Boolean).join(" ");
    const lookup = await findDecisionLookup(tx, organizationId, "VERIFIED");
    // It keeps the stage of the older receipts, which no total reads, so the money is not counted twice.
    await tx.payment.update({ where: { id: paymentId, organizationId }, data: { status: "VERIFIED", remarks, rejectionReason: null, verifiedById: userId, verifiedAt: new Date() }, select: { id: true } });
    await tx.paymentVerification.create({ data: { organizationId, paymentId, decisionId: lookup.id, utr: row.utr, remarks, decidedById: userId } });
    await tx.auditLog.create({
      data: { organizationId, actorUserId: userId, action: "consultancy.receipt_already_recorded", recordType: "Payment", recordId: paymentId, metadata: { studentId, entryId: entry.id, receiptNo: number } },
    });
    await tx.studentUpdate.create({
      data: {
        organizationId, studentId, typeId: lookup.id, createdById: userId, title: "Payment receipt verified",
        message: `Your receipt of ${inRupees(row.amount)} is for payment ${number}, which is already counted. Your totals do not change.`,
      },
    });
  });

/** Verifies, rejects or closes a receipt. Each receipt can be decided once. */
export const decideReceipt = async (user: ReceiptUser, paymentId: string, input: z.infer<typeof receiptDecisionSchema>) => {
  if (user.isAdmin)
    throw new ApiError(403, "FORBIDDEN", "Organization Admins can view receipts but cannot verify or reject them. Give an employee the Verify Student Receipts permission.");
  if (input.decision === "RECORDED") await closeRecordedReceipt(user, paymentId, input.reason);
  else
    await verifyPayment({
      organizationId: user.organizationId,
      actorUserId: user.userId,
      paymentId,
      decision: input.decision,
      reason: input.reason,
      ...(input.decision === "VERIFIED" ? { utr: input.utr, amountPaid: Number(input.amountPaid) } : {}),
      receipts: { ownOnly: user.ownOnly, moneyArrived: input.decision === "VERIFIED" && input.moneyArrived },
    });
  return getReceipt(user, paymentId);
};

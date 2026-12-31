import { istDay } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;
const ZERO = new Prisma.Decimal(0);

/** The most any student pays for registration, at once or in parts. Registration is complete when all of it is verified. */
export const REGISTRATION_FEE = 20_000;
export const OPEN_ATTEMPT = ["STARTED", "PROCESSING"] as const;

/** Today in India, as the date a daily limit is counted on. */
export const limitDay = (now = new Date()) => new Date(istDay(now));
export const inRupees = (value: Prisma.Decimal | number) =>
  `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Payments, proofs and cancellations for one student run one at a time, so their checks cannot overlap. */
export const lockStudentPayments = (tx: Tx, organizationId: string, studentId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-proof:${organizationId}:${studentId}`}, 0))`;

export const hasOpenAttempt = async (tx: Tx, organizationId: string, studentId: string) =>
  Boolean(await tx.paymentAttempt.findFirst({
    where: { organizationId, studentId, status: { in: [...OPEN_ATTEMPT] } },
    select: { id: true },
  }));

/**
 * What was already done with the money above the fee. A refund went back to the student, so it is not paid any more. Kept
 * money stays paid and only needs no further decision.
 */
export const readSettledExtra = async (tx: Tx, organizationId: string, studentId: string) => {
  const rows = await tx.studentRefund.findMany({ where: { organizationId, studentId, recordedAt: { not: null } }, select: { decision: true, amount: true } });
  const sum = (decision: string) => rows.reduce((total, row) => (row.decision === decision ? total.plus(row.amount!) : total), ZERO);
  return { refunded: sum("REFUND"), kept: sum("KEEP") };
};

/**
 * What the student has paid, what is still being checked, and what is left. Pending money is kept apart from the rest,
 * so payments that arrive together cannot pass the limit. Call it under lockStudentPayments before adding anything.
 * `olderReceipts` is the part of `pending` that was sent as a Remaining Fee receipt before 2026-12-31. The student
 * cannot pay that amount again meanwhile, but it takes no room from a receipt that staff are deciding.
 */
export const readRegistrationFee = async (tx: Tx, organizationId: string, studentId: string) => {
  const mine = { organizationId, studentId };
  const payments = await tx.payment.findMany({
    where: { ...mine, OR: [{ stage: "REGISTRATION", status: "VERIFIED" }, { status: "PENDING", amount: { gt: 0 }, proofFileKey: { not: "" } }] },
    select: { stage: true, status: true, amount: true, amountPaid: true },
  });
  // A submitted receipt already has its row in Payment, so only open attempts are added here.
  const attempts = await tx.paymentAttempt.aggregate({ where: { ...mine, status: { in: [...OPEN_ATTEMPT] } }, _sum: { amount: true } });
  const links = await tx.paymentLink.aggregate({ where: { ...mine, stage: "REGISTRATION", status: { in: ["CREATING", "ACTIVE"] } }, _sum: { amount: true } });
  const { refunded, kept } = await readSettledExtra(tx, organizationId, studentId);
  // Only money above the fee is ever refunded, so a refund never opens the fee again.
  const paid = payments.reduce((sum, row) => (row.status === "VERIFIED" ? sum.plus(row.amountPaid ?? row.amount) : sum), ZERO).minus(refunded);
  const pending = payments
    .reduce((sum, row) => (row.status === "PENDING" ? sum.plus(row.amount) : sum), ZERO)
    .plus(attempts._sum.amount ?? 0)
    .plus(links._sum.amount ?? 0);
  const olderReceipts = payments.reduce((sum, row) => (row.stage === "REMAINING" ? sum.plus(row.amount) : sum), ZERO);
  return {
    paid,
    pending,
    olderReceipts,
    remaining: Prisma.Decimal.max(ZERO, new Prisma.Decimal(REGISTRATION_FEE).minus(paid).minus(pending)),
    /** Verified money above the fee that was not refunded. */
    excess: Prisma.Decimal.max(ZERO, paid.minus(REGISTRATION_FEE)),
    refunded,
    /** The part of `excess` that is not recorded as kept. It is in Refunds, waiting for the Admin or for Accounts. */
    unsettled: Prisma.Decimal.max(ZERO, paid.minus(REGISTRATION_FEE).minus(kept)),
  };
};

/**
 * What can still be approved for a receipt that is being checked without going above the fee. Its own amount is part of
 * the pending money, so it is free for it.
 */
export const openForReceipt = (fee: Awaited<ReturnType<typeof readRegistrationFee>>, receipt: { stage: string; amount: Prisma.Decimal }) =>
  Prisma.Decimal.max(ZERO, new Prisma.Decimal(REGISTRATION_FEE).minus(fee.paid).minus(fee.pending).plus(fee.olderReceipts).plus(receipt.stage === "REGISTRATION" ? receipt.amount : 0));

export const toPublicFee = (fee: Awaited<ReturnType<typeof readRegistrationFee>>) => ({
  limit: REGISTRATION_FEE,
  paid: Number(fee.paid),
  pending: Number(fee.pending),
  remaining: Number(fee.remaining),
  excess: Number(fee.excess),
  refunded: Number(fee.refunded),
});

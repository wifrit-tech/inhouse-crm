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
 * What the student has paid, what is still being checked, and what is left. Pending money is kept apart from the rest,
 * so payments that arrive together cannot pass the limit. Call it under lockStudentPayments before adding anything.
 */
export const readRegistrationFee = async (tx: Tx, organizationId: string, studentId: string) => {
  const mine = { organizationId, studentId };
  const payments = await tx.payment.findMany({
    where: { ...mine, stage: "REGISTRATION", OR: [{ status: "VERIFIED" }, { status: "PENDING", amount: { gt: 0 }, proofFileKey: { not: "" } }] },
    select: { status: true, amount: true, amountPaid: true },
  });
  // A submitted receipt already has its row in Payment, so only open attempts are added here.
  const attempts = await tx.paymentAttempt.aggregate({ where: { ...mine, status: { in: [...OPEN_ATTEMPT] } }, _sum: { amount: true } });
  const links = await tx.paymentLink.aggregate({ where: { ...mine, stage: "REGISTRATION", status: { in: ["CREATING", "ACTIVE"] } }, _sum: { amount: true } });
  const paid = payments.reduce((sum, row) => (row.status === "VERIFIED" ? sum.plus(row.amountPaid ?? row.amount) : sum), ZERO);
  const pending = payments
    .reduce((sum, row) => (row.status === "PENDING" ? sum.plus(row.amount) : sum), ZERO)
    .plus(attempts._sum.amount ?? 0)
    .plus(links._sum.amount ?? 0);
  return { paid, pending, remaining: Prisma.Decimal.max(ZERO, new Prisma.Decimal(REGISTRATION_FEE).minus(paid).minus(pending)) };
};

export const toPublicFee = (fee: Awaited<ReturnType<typeof readRegistrationFee>>) => ({
  limit: REGISTRATION_FEE,
  paid: Number(fee.paid),
  pending: Number(fee.pending),
  remaining: Number(fee.remaining),
});

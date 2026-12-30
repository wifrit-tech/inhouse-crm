import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";

const day = z.string().date().optional();
export const attemptQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["STARTED", "PROCESSING", "SUBMITTED", "PAID", "FAILED", "CLOSED", "REVIEW"]).optional(),
  accountId: z.string().max(64).optional(),
  from: day,
  to: day,
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
type Filters = z.infer<typeof attemptQuerySchema>;

/** Staff choose whole days in India, and dates are stored in UTC. */
const indiaDayStart = (value: string, addDays = 0) => new Date(Date.parse(`${value}T00:00:00+05:30`) + addDays * 24 * 60 * 60 * 1000);

const attemptWhere = (organizationId: string, { search, status, accountId, from, to }: Filters): Prisma.PaymentAttemptWhereInput => {
  const contains = search ? { contains: search, mode: "insensitive" as const } : undefined;
  return {
    organizationId, status, accountId,
    ...(from || to ? { createdAt: { ...(from ? { gte: indiaDayStart(from) } : {}), ...(to ? { lt: indiaDayStart(to, 1) } : {}) } } : {}),
    ...(contains ? { OR: [{ reference: contains }, { razorpayPaymentId: contains }, { student: { OR: [{ fullName: contains }, { registrationId: contains }, { phone: contains }] } }] } : {}),
  };
};

/** Every attempt to pay the registration fee, newest first, with the total of each status for the same filters. */
export const listPaymentAttempts = (organizationId: string, filters: Filters) =>
  tenantTransaction(organizationId, async (tx) => {
    const where = attemptWhere(organizationId, filters);
    const rows = await tx.paymentAttempt.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize,
      select: {
        id: true, amount: true, status: true, failReason: true, reviewReason: true, reference: true, razorpayPaymentId: true, paymentId: true, createdAt: true, finishedAt: true,
        account: { select: { id: true, name: true, kind: true } }, student: { select: { id: true, fullName: true, registrationId: true } },
      },
    });
    const groups = await tx.paymentAttempt.groupBy({ by: ["status"], where: attemptWhere(organizationId, { ...filters, status: undefined }), _count: { _all: true }, _sum: { amount: true } });
    // Names only, for the account filter. Bank details need the permission to manage accounts.
    const accounts = await tx.paymentReceivingAccount.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, name: true } });
    return {
      attempts: rows.map(({ razorpayPaymentId, ...row }) => ({ ...row, amount: Number(row.amount), reference: row.reference ?? razorpayPaymentId })),
      totals: groups.map(({ status, _count, _sum }) => ({ status, count: _count._all, amount: Number(_sum.amount ?? 0) })),
      accounts,
      total: await tx.paymentAttempt.count({ where }),
    };
  });

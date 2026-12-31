import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import type { ConsultancyUser } from "./access.js";
import { studentWhere, type StudentFilters } from "./filters.js";
import { DUES, PAID, studentMoneyFrom } from "./receivable-list.js";
import { readStudentPage, type ConsultancyPerson, type Slice } from "./student-list.js";

export interface CancelledRow extends ConsultancyPerson {
  cancelledAt: Date;
  cancelReason: string;
  cancelledBy: string | null;
  /** Empty when no total fee was added. The dues are then empty too. */
  totalFee: Prisma.Decimal | null;
  /** Includes the registration fee. */
  paid: Prisma.Decimal;
  concession: Prisma.Decimal;
  dues: Prisma.Decimal | null;
  feeStatus: "PAID" | "UNPAID";
}

/**
 * The amounts are those at cancellation, because payments, reversals and fee changes are refused from then on.
 * The one exception is a registration proof sent before it: if Accounts approves that later, the money counts here too.
 */
const cancelledFrom = (organizationId: string) => Prisma.sql`${studentMoneyFrom(organizationId)}
  LEFT JOIN "User" cb ON cb."id" = s."cancelledById" AND cb."organizationId" = s."organizationId"`;
const CONCESSION = Prisma.sql`coalesce(ca."concessionTotal", 0)`;
const DUES_IF_FEE = Prisma.sql`(CASE WHEN ca."studentId" IS NOT NULL THEN ${DUES} END)`;
/** Whether any money was received, not whether the whole fee was paid. */
const STATUS = Prisma.sql`(CASE WHEN ${PAID} > 0 THEN 'PAID' ELSE 'UNPAID' END)`;

const cancelledWhere = (user: ConsultancyUser, filters: StudentFilters) =>
  studentWhere(user, filters, STATUS, [Prisma.sql`s."cancelledAt" IS NOT NULL`]);

/** Every student cancelled after registration, the latest first unless another order is chosen. */
export const listCancelledStudents = (user: ConsultancyUser, filters: StudentFilters, slice: Slice) =>
  tenantTransaction(user.organizationId, (tx) =>
    readStudentPage<CancelledRow>(tx, user, filters.sort ? filters : { ...filters, sort: "cancelledAt", order: "desc" }, slice, {
      from: cancelledFrom(user.organizationId),
      where: cancelledWhere(user, filters),
      sort: {
        cancelledAt: [Prisma.sql`s."cancelledAt"`],
        cancelledBy: [Prisma.sql`cb."name"`],
        paid: [PAID],
        concession: [CONCESSION],
        dues: [DUES_IF_FEE],
      },
      columns: Prisma.sql`s."cancelledAt", s."cancelReason", cb."name" AS "cancelledBy", ca."totalFee", ${PAID} AS "paid",
        ${CONCESSION} AS "concession", ${DUES_IF_FEE} AS "dues", ${STATUS} AS "feeStatus"`,
    }),
  );

/** The cards follow every filter except Payment, because they are the split by it. */
export const cancelledSummary = (user: ConsultancyUser, { feeStatus: _split, ...filters }: StudentFilters) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const [row] = await tx.$queryRaw<
      Array<{ total: number; paid: number; unpaid: number; receivedAmount: Prisma.Decimal; duesAmount: Prisma.Decimal }>
    >`
      SELECT count(*)::int AS "total",
        (count(*) FILTER (WHERE ${STATUS} = 'PAID'))::int AS "paid",
        (count(*) FILTER (WHERE ${STATUS} = 'UNPAID'))::int AS "unpaid",
        coalesce(sum(${PAID}), 0) AS "receivedAmount",
        coalesce(sum(${DUES_IF_FEE}), 0) AS "duesAmount"
      ${cancelledFrom(user.organizationId)} ${cancelledWhere(user, filters)}`;
    return row!;
  });

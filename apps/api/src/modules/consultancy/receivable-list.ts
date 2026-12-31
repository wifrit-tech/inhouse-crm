import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { istDay } from "../batches/filters.js";
import type { ConsultancyUser } from "./access.js";
import { studentWhere, type StudentFilters } from "./filters.js";
import {
  FIRST_COLLEGE,
  readStudentPage,
  SECOND_COLLEGE,
  STUDENT_FROM,
  type ConsultancyPerson,
  type Slice,
} from "./student-list.js";

export interface ReceivableRow extends ConsultancyPerson {
  firstCollege: string | null;
  secondCollege: string | null;
  /** A calendar day in India. */
  firstPaymentOn: Date | null;
  totalFee: Prisma.Decimal;
  /** Part of `paid`. */
  registration: Prisma.Decimal;
  paid: Prisma.Decimal;
  concession: Prisma.Decimal;
  dues: Prisma.Decimal;
  feeStatus: "PAID" | "DUES";
}

/**
 * STUDENT_FROM with the registration money, which is read from "Payment" and "StudentRefund" by the same rule as readFeeTotals in fees.ts.
 * Keep the two alike. The totals are grouped for all students at once, which measured four times faster than one
 * lookup per student.
 */
export const studentMoneyFrom = (organizationId: string) => Prisma.sql`${STUDENT_FROM}
  LEFT JOIN (
    SELECT p."studentId", sum(coalesce(p."amountPaid", p."amount")) AS "amount",
      min(${istDay(Prisma.sql`coalesce(p."paidOn", p."createdAt")`)}) FILTER (WHERE coalesce(p."amountPaid", p."amount") > 0) AS "firstOn"
    FROM "Payment" p
    WHERE p."organizationId" = ${organizationId} AND p."stage" = 'REGISTRATION' AND p."status" = 'VERIFIED'
    GROUP BY p."studentId"
  ) reg ON reg."studentId" = s."id"
  LEFT JOIN (
    SELECT r."studentId", sum(r."amount") FILTER (WHERE r."decision" = 'REFUND') AS "refunded", sum(r."amount") FILTER (WHERE r."decision" = 'KEEP') AS "kept"
    FROM "StudentRefund" r
    WHERE r."organizationId" = ${organizationId} AND r."recordedAt" IS NOT NULL
    GROUP BY r."studentId"
  ) ref ON ref."studentId" = s."id"`;
const receivableFrom = (organizationId: string) => Prisma.sql`${studentMoneyFrom(organizationId)}
  LEFT JOIN (
    SELECT e."studentId", min(e."entryDate") AS "firstOn"
    FROM "ConsultancyEntry" e
    WHERE e."organizationId" = ${organizationId} AND e."type" = 'PAYMENT' AND e."reversedAt" IS NULL
      AND (e."chequeStatus" IS NULL OR e."chequeStatus" = 'CLEARED')
    GROUP BY e."studentId"
  ) pay ON pay."studentId" = s."id"`;
/** Before refunds. */
export const REGISTRATION_RECEIVED = Prisma.sql`coalesce(reg."amount", 0)`;
export const REFUNDED = Prisma.sql`coalesce(ref."refunded", 0)`;
/** Money above the registration fee that stays in the full fee. */
export const KEPT = Prisma.sql`coalesce(ref."kept", 0)`;
const REGISTRATION = Prisma.sql`(${REGISTRATION_RECEIVED} - ${REFUNDED})`;
/** Students without a total fee have no account yet. */
export const PAID = Prisma.sql`(${REGISTRATION} + coalesce(ca."paidTotal", 0))`;
/** Below zero when more than the full fee was paid. Empty without a total fee. */
export const UNROUNDED_DUES = Prisma.sql`(ca."totalFee" - ${PAID} - ca."concessionTotal")`;
/**
 * Never below zero: a registration payment verified after everything was paid leaves nothing due.
 * Only for students with a total fee, because greatest() skips empty values.
 */
export const DUES = Prisma.sql`greatest(${UNROUNDED_DUES}, 0)`;
const STATUS = Prisma.sql`(CASE WHEN ${DUES} > 0 THEN 'DUES' ELSE 'PAID' END)`;
/** least() skips empty values. */
const FIRST_PAYMENT = Prisma.sql`least(reg."firstOn", pay."firstOn")`;

/** Active students whose total fee was added. The others are on the Student Consultancy List. */
const receivableWhere = (user: ConsultancyUser, filters: StudentFilters) =>
  studentWhere(user, filters, STATUS, [
    Prisma.sql`ca."studentId" IS NOT NULL`,
    Prisma.sql`s."cancelledAt" IS NULL`,
  ]);

export const listReceivables = (
  user: ConsultancyUser,
  filters: StudentFilters,
  slice: Slice,
) =>
  tenantTransaction(user.organizationId, (tx) =>
    readStudentPage<ReceivableRow>(tx, user, filters, slice, {
      from: receivableFrom(user.organizationId),
      where: receivableWhere(user, filters),
      sort: {
        firstCollege: [FIRST_COLLEGE],
        secondCollege: [SECOND_COLLEGE],
        firstPaymentOn: [FIRST_PAYMENT],
        paid: [PAID],
        dues: [DUES],
        feeStatus: [STATUS],
      },
      columns: Prisma.sql`${FIRST_COLLEGE} AS "firstCollege", ${SECOND_COLLEGE} AS "secondCollege", ${FIRST_PAYMENT} AS "firstPaymentOn",
        ca."totalFee", ${REGISTRATION} AS "registration", ${PAID} AS "paid", ca."concessionTotal" AS "concession",
        ${DUES} AS "dues", ${STATUS} AS "feeStatus"`,
    }),
  );

/** The cards follow every filter except Status, because Paid and Dues are the split by it. */
export const receivableSummary = (
  user: ConsultancyUser,
  { feeStatus: _split, ...filters }: StudentFilters,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const [row] = await tx.$queryRaw<
      Array<{
        total: number;
        paid: number;
        dues: number;
        totalFees: Prisma.Decimal;
        receivedAmount: Prisma.Decimal;
        duesAmount: Prisma.Decimal;
      }>
    >`
      SELECT count(*)::int AS "total",
        (count(*) FILTER (WHERE ${STATUS} = 'PAID'))::int AS "paid",
        (count(*) FILTER (WHERE ${STATUS} = 'DUES'))::int AS "dues",
        coalesce(sum(ca."totalFee"), 0) AS "totalFees",
        coalesce(sum(${PAID}), 0) AS "receivedAmount",
        coalesce(sum(${DUES}), 0) AS "duesAmount"
      ${receivableFrom(user.organizationId)} ${receivableWhere(user, filters)}`;
    return row!;
  });

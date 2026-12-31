import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { orderBy } from "../batches/filters.js";
import { REGISTRATION_PAID } from "../batches/student-list.js";
import { STATUS, STATUS_AT, translationConditions, type TranslationFilters, type TranslationStatus } from "./filters.js";

export interface TranslationRow {
  applicationId: string;
  studentId: string;
  leadId: string | null;
  counsellor: string | null;
  source: string | null;
  branch: string;
  /** Such as 21Y 11M 0D. */
  age: string | null;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  country: string;
  college: string;
  collegeType: "SELF" | "OTHER" | null;
  translator: string | null;
  status: TranslationStatus;
  appliedAt: Date | null;
  receivedAt: Date | null;
}

/** One row per student, for their first college: the active application with the lowest preference. */
const FROM = Prisma.sql`
  FROM "Student" s
  JOIN LATERAL (
    SELECT fa."id", fa."collegeId" FROM "CollegeApplication" fa
    WHERE fa."studentId" = s."id" AND fa."organizationId" = s."organizationId" AND fa."withdrawnAt" IS NULL
    ORDER BY fa."preference", fa."id" LIMIT 1
  ) a ON true
  JOIN "College" c ON c."id" = a."collegeId" AND c."organizationId" = s."organizationId"
  JOIN "Branch" br ON br."id" = s."branchId" AND br."organizationId" = s."organizationId"
  LEFT JOIN "Lead" l ON l."id" = s."leadId" AND l."organizationId" = s."organizationId"
  LEFT JOIN "LeadSource" ls ON ls."id" = l."sourceId" AND ls."organizationId" = s."organizationId"
  LEFT JOIN "User" co ON co."id" = l."assignedEmployeeId" AND co."organizationId" = s."organizationId"
  LEFT JOIN "Agent" ag ON ag."id" = s."agentId" AND ag."organizationId" = s."organizationId"
  LEFT JOIN "DocumentTranslation" t ON t."applicationId" = a."id" AND t."organizationId" = s."organizationId"
  LEFT JOIN "LookupValue" tr ON tr."id" = t."translatorId" AND tr."organizationId" = s."organizationId"`;

/** Paid students are eligible. A student already sent to a translator always stays on the list. */
const where = (organizationId: string, conditions: Prisma.Sql[] = []) =>
  Prisma.sql`WHERE ${Prisma.join([
    Prisma.sql`s."organizationId" = ${organizationId}`, Prisma.sql`s."cancelledAt" IS NULL`,
    Prisma.sql`(t."id" IS NOT NULL OR ${REGISTRATION_PAID})`, ...conditions,
  ], " AND ")}`;

const AGE = Prisma.sql`age((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp, s."dob"::timestamp)`;
const COLUMNS = Prisma.sql`
  a."id" AS "applicationId", s."id" AS "studentId", l."id" AS "leadId", co."name" AS "counsellor",
  coalesce(ag."name", ls."name", initcap(replace(l."source"::text, '_', ' '))) AS "source",
  br."branchName" AS "branch",
  extract(year FROM ${AGE})::int || 'Y ' || extract(month FROM ${AGE})::int || 'M ' || extract(day FROM ${AGE})::int || 'D' AS "age",
  s."registrationId", s."fullName", s."fatherName", s."phone", c."country", c."name" AS "college",
  c."collegeType"::text AS "collegeType", tr."label" AS "translator", ${STATUS} AS "status", t."appliedAt", t."receivedAt"`;

const SORT: Record<string, Prisma.Sql[]> = {
  leadId: [Prisma.sql`l."id"`],
  counsellor: [Prisma.sql`co."name"`],
  source: [Prisma.sql`"source"`],
  branch: [Prisma.sql`br."branchName"`],
  // An older student has an earlier date of birth, so the age in days is compared.
  age: [Prisma.sql`(current_date - s."dob")`],
  registrationId: [Prisma.sql`s."registrationId"`],
  fullName: [Prisma.sql`s."fullName"`],
  fatherName: [Prisma.sql`s."fatherName"`],
  country: [Prisma.sql`c."country"`],
  college: [Prisma.sql`c."name"`],
  translator: [Prisma.sql`tr."label"`],
  status: [STATUS, STATUS_AT],
};

export const listTranslations = (organizationId: string, filters: TranslationFilters, slice: { limit: number; offset: number }) =>
  tenantTransaction(organizationId, async (tx) => {
    const matching = where(organizationId, translationConditions(filters));
    const [count] = await tx.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS "total" ${FROM} ${matching}`;
    const rows = await tx.$queryRaw<TranslationRow[]>`
      SELECT ${COLUMNS} ${FROM} ${matching}
      ORDER BY ${orderBy(SORT, filters, Prisma.sql`${STATUS_AT} DESC, s."id"`)}
      LIMIT ${slice.limit} OFFSET ${slice.offset}`;
    return { rows, total: count?.total ?? 0 };
  });

/** The rows of these applications that are on the list now. Others are withdrawn, unpaid or not the first college. */
export const findTranslations = (tx: PrismaClient, organizationId: string, applicationIds: readonly string[]) =>
  tx.$queryRaw<TranslationRow[]>`
    SELECT ${COLUMNS} ${FROM} ${where(organizationId, [Prisma.sql`a."id" IN (${Prisma.join([...applicationIds])})`])}`;

const COUNTS = Prisma.sql`count(*)::int AS "eligible",
  count(*) FILTER (WHERE t."id" IS NULL)::int AS "pending",
  count(*) FILTER (WHERE t."status" = 'APPLIED')::int AS "applied",
  count(*) FILTER (WHERE t."status" = 'RECEIVED')::int AS "received"`;
interface Counts { eligible: number; pending: number; applied: number; received: number }

const ACTIVITY = { "translation.applied": "APPLIED", "translation.received": "RECEIVED", "translation.undone": "UNDONE" } as const;

export const translationSummary = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const all = where(organizationId);
    const [totals] = await tx.$queryRaw<Counts[]>`SELECT ${COUNTS} ${FROM} ${all}`;
    const colleges = await tx.$queryRaw<Array<Counts & { id: string; name: string; collegeType: string | null }>>`
      SELECT c."id", c."name", c."collegeType"::text AS "collegeType", ${COUNTS} ${FROM} ${all}
      GROUP BY c."id", c."name", c."collegeType" ORDER BY "pending" DESC, "eligible" DESC, c."name" LIMIT 10`;
    const translators = await tx.$queryRaw<Array<{ id: string; name: string; applied: number; received: number; oldestAppliedAt: Date | null }>>`
      SELECT tr."id", tr."label" AS "name", count(*) FILTER (WHERE t."status" = 'APPLIED')::int AS "applied",
        count(*) FILTER (WHERE t."status" = 'RECEIVED')::int AS "received",
        min(t."appliedAt") FILTER (WHERE t."status" = 'APPLIED') AS "oldestAppliedAt"
      ${FROM} ${where(organizationId, [Prisma.sql`t."id" IS NOT NULL`])}
      GROUP BY tr."id", tr."label" ORDER BY "applied" DESC, "received" DESC, tr."label"`;
    const activity = await tx.auditLog.findMany({
      where: { organizationId, action: { in: Object.keys(ACTIVITY) } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 8,
      select: { id: true, action: true, recordId: true, createdAt: true, actor: { select: { name: true } } },
    });
    const applications = new Map((await tx.collegeApplication.findMany({
      where: { organizationId, id: { in: activity.flatMap(({ recordId }) => recordId ?? []) } },
      select: { id: true, student: { select: { fullName: true, registrationId: true } } },
    })).map(({ id, student }) => [id, student]));
    return {
      ...(totals ?? { eligible: 0, pending: 0, applied: 0, received: 0 }),
      colleges,
      translators,
      activity: activity.map(({ id, action, recordId, createdAt, actor }) => ({
        id, createdAt, actor: actor?.name ?? null, change: ACTIVITY[action as keyof typeof ACTIVITY],
        student: applications.get(recordId ?? "") ?? null,
      })),
    };
  });

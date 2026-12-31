import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { contains } from "../batches/filters.js";

export const INVITATION_STATUSES = ["PENDING", "REQUESTED", "RECEIVED"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];
export const invitationListSchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    status: z.enum(INVITATION_STATUSES).optional(),
    collegeId: z.string().trim().max(128).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export interface InvitationRow {
  applicationId: string;
  studentId: string;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  college: string;
  country: string;
  status: InvitationStatus;
  /** The college refused the last request. */
  rejected: boolean;
  /** When the current status was set. */
  statusAt: Date | null;
  entryDate: string | null;
  expiryDate: string | null;
  hasFile: boolean;
}

const FROM = Prisma.sql`
  FROM "CollegeApplication" a
  JOIN "Student" s ON s."id" = a."studentId" AND s."organizationId" = a."organizationId"
  JOIN "College" c ON c."id" = a."collegeId" AND c."organizationId" = a."organizationId"
  LEFT JOIN "LookupValue" es ON es."id" = a."examStatusId" AND es."organizationId" = a."organizationId"
  LEFT JOIN "LookupValue" i ON i."id" = a."invitationStatusId" AND i."organizationId" = a."organizationId"
  LEFT JOIN LATERAL (
    SELECT h."createdAt" FROM "CollegeApplicationHistory" h
    WHERE h."applicationId" = a."id" AND h."organizationId" = a."organizationId" AND h."eventType" = 'INVITATION_UPDATED'
    ORDER BY h."createdAt" DESC LIMIT 1
  ) h ON true`;
/** The application has finer steps. Here everything between the request and the letter is "Request Sent". */
const STATUS = Prisma.sql`CASE WHEN i."code" = 'RECEIVED' THEN 'RECEIVED' WHEN i."code" IN ('APPLIED', 'UNDER_PROCESSING', 'ON_HOLD') THEN 'REQUESTED' ELSE 'PENDING' END`;
/** The same rule for a code read from the history. */
const statusOf = (code: string | null): InvitationStatus =>
  code === "RECEIVED" ? "RECEIVED" : ["APPLIED", "UNDER_PROCESSING", "ON_HOLD"].includes(code ?? "") ? "REQUESTED" : "PENDING";
interface Counts { eligible: number; pending: number; requested: number; received: number }
/** The exam is done and not failed. A student whose invitation has started stays on the list. */
const where = (organizationId: string, conditions: Prisma.Sql[] = []) =>
  Prisma.sql`WHERE ${Prisma.join([
    Prisma.sql`a."organizationId" = ${organizationId}`, Prisma.sql`a."withdrawnAt" IS NULL`, Prisma.sql`s."cancelledAt" IS NULL`,
    Prisma.sql`(es."code" IN ('COMPLETED', 'PASSED', 'NOT_REQUIRED') OR ${STATUS} <> 'PENDING')`, ...conditions,
  ], " AND ")}`;
const COLUMNS = Prisma.sql`a."id" AS "applicationId", s."id" AS "studentId", s."registrationId", s."fullName", s."fatherName", s."phone",
  c."name" AS "college", c."country", ${STATUS} AS "status", coalesce(i."code" = 'REJECTED', false) AS "rejected",
  h."createdAt" AS "statusAt", to_char(a."invitationEntryDate", 'YYYY-MM-DD') AS "entryDate",
  to_char(a."invitationExpiryDate", 'YYYY-MM-DD') AS "expiryDate", a."invitationFileKey" IS NOT NULL AS "hasFile"`;

export const listInvitations = (organizationId: string, query: z.infer<typeof invitationListSchema>) =>
  tenantTransaction(organizationId, async (tx) => {
    const matching = where(organizationId, [
      ...(query.search
        ? [Prisma.sql`(${Prisma.join([Prisma.sql`s."registrationId"`, Prisma.sql`s."fullName"`, Prisma.sql`s."phone"`].map((column) => contains(column, query.search!)), " OR ")})`]
        : []),
      ...(query.status ? [Prisma.sql`${STATUS} = ${query.status}`] : []),
      ...(query.collegeId ? [Prisma.sql`a."collegeId" = ${query.collegeId}`] : []),
    ]);
    const [count] = await tx.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS "total" ${FROM} ${matching}`;
    const rows = await tx.$queryRaw<InvitationRow[]>`
      SELECT ${COLUMNS} ${FROM} ${matching} ORDER BY c."name", s."fullName", a."id" LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
    return { rows, total: count?.total ?? 0 };
  });

/** The rows of these applications that are on the list now. */
export const findInvitations = (tx: PrismaClient, organizationId: string, applicationIds: string[]) =>
  tx.$queryRaw<InvitationRow[]>`SELECT ${COLUMNS} ${FROM} ${where(organizationId, [Prisma.sql`a."id" IN (${Prisma.join(applicationIds)})`])}`;

export const invitationSummary = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    // Every college is returned, because the list page also uses them as its filter.
    const colleges = await tx.$queryRaw<Array<Counts & { id: string; name: string; oldestRequestedAt: Date | null }>>`
      SELECT c."id", c."name", count(*)::int AS "eligible",
        count(*) FILTER (WHERE ${STATUS} = 'PENDING')::int AS "pending",
        count(*) FILTER (WHERE ${STATUS} = 'REQUESTED')::int AS "requested",
        count(*) FILTER (WHERE ${STATUS} = 'RECEIVED')::int AS "received",
        min(h."createdAt") FILTER (WHERE ${STATUS} = 'REQUESTED') AS "oldestRequestedAt"
      ${FROM} ${where(organizationId)} GROUP BY c."id", c."name" ORDER BY "pending" DESC, "eligible" DESC, c."name"`;
    const waiting = await tx.$queryRaw<InvitationRow[]>`
      SELECT ${COLUMNS} ${FROM} ${where(organizationId, [Prisma.sql`${STATUS} = 'REQUESTED'`])}
      ORDER BY h."createdAt" NULLS LAST, a."id" LIMIT 8`;
    const activity = await tx.collegeApplicationHistory.findMany({
      where: { organizationId, eventType: "INVITATION_UPDATED" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 8,
      select: {
        id: true, newValue: true, createdAt: true, changedBy: { select: { name: true } },
        application: { select: { student: { select: { fullName: true, registrationId: true } } } },
      },
    });
    const sum = (key: keyof Counts) => colleges.reduce((total, college) => total + college[key], 0);
    return {
      eligible: sum("eligible"), pending: sum("pending"), requested: sum("requested"), received: sum("received"),
      colleges,
      waiting: waiting.map(({ applicationId, registrationId, fullName, college, statusAt }) => ({ applicationId, registrationId, fullName, college, statusAt })),
      activity: activity.map(({ id, newValue, createdAt, changedBy, application }) => ({
        id, createdAt, actor: changedBy.name, student: application.student, status: statusOf(newValue), rejected: newValue === "REJECTED",
      })),
    };
  });

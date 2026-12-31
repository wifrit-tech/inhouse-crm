import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { contains } from "../batches/filters.js";
import type { ExamType } from "./message.js";

export const EXAM_STATUSES = ["PENDING", "SCHEDULED", "PASSED", "FAILED"] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];
const paging = {
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
const examType = z.enum(["WRITTEN", "INTERVIEW"]);
export const batchListSchema = z.object({ ...paging, type: examType.optional() }).strict();
export const studentListSchema = z.object({ ...paging, status: z.enum(EXAM_STATUSES).optional() }).strict();
export const eligibleSchema = z.object({ ...paging, type: examType }).strict();

export interface ExamStudentRow {
  applicationId: string;
  registrationId: string;
  fullName: string;
  phone: string;
  email: string | null;
  college: string;
  status: ExamStatus;
  examBatchId: string | null;
  memberId: string | null;
  examName: string | null;
  examType: ExamType | null;
  examAt: Date | null;
}

/** `m` is the exam that matters now: one still to come, otherwise the last one. */
const FROM = Prisma.sql`
  FROM "CollegeApplication" a
  JOIN "Student" s ON s."id" = a."studentId" AND s."organizationId" = a."organizationId"
  JOIN "College" c ON c."id" = a."collegeId" AND c."organizationId" = a."organizationId"
  LEFT JOIN "User" u ON u."id" = s."userId" AND u."organizationId" = a."organizationId"
  LEFT JOIN "DocumentTranslation" t ON t."applicationId" = a."id" AND t."organizationId" = a."organizationId"
  LEFT JOIN "LookupValue" es ON es."id" = a."examStatusId" AND es."organizationId" = a."organizationId"
  LEFT JOIN LATERAL (
    SELECT ebs."id" AS "memberId", eb."id", eb."name", eb."type", eb."examAt", ebs."result"
    FROM "ExamBatchStudent" ebs JOIN "ExamBatch" eb ON eb."id" = ebs."examBatchId" AND eb."organizationId" = ebs."organizationId"
    WHERE ebs."applicationId" = a."id" AND ebs."organizationId" = a."organizationId"
    ORDER BY (ebs."result" = 'PENDING') DESC, eb."examAt" DESC, ebs."id" LIMIT 1
  ) m ON true`;
const STATUS = Prisma.sql`CASE
  WHEN m."result" = 'PENDING' THEN 'SCHEDULED' WHEN m."id" IS NOT NULL THEN m."result"::text
  WHEN es."code" = 'FAILED' THEN 'FAILED' ELSE 'PENDING' END`;
/** Exams that were finished in the application itself, without a batch, are not managed here. */
const where = (organizationId: string, conditions: Prisma.Sql[] = []) =>
  Prisma.sql`WHERE ${Prisma.join([
    Prisma.sql`a."organizationId" = ${organizationId}`, Prisma.sql`a."withdrawnAt" IS NULL`, Prisma.sql`s."cancelledAt" IS NULL`,
    Prisma.sql`(m."id" IS NOT NULL OR (t."status" = 'RECEIVED' AND coalesce(es."code", '') NOT IN ('COMPLETED', 'PASSED', 'NOT_REQUIRED')))`,
    ...conditions,
  ], " AND ")}`;
const search = (text: string | undefined) =>
  text
    ? [Prisma.sql`(${Prisma.join([Prisma.sql`s."registrationId"`, Prisma.sql`s."fullName"`, Prisma.sql`s."phone"`, Prisma.sql`c."name"`].map((column) => contains(column, text)), " OR ")})`]
    : [];
/** The translation is back, and the student has no coming or passed exam of this type. After a failure they can sit it again. */
const eligible = (type: ExamType) => [
  Prisma.sql`t."status" = 'RECEIVED'`,
  Prisma.sql`NOT EXISTS (
    SELECT 1 FROM "ExamBatchStudent" x JOIN "ExamBatch" xb ON xb."id" = x."examBatchId" AND xb."organizationId" = x."organizationId"
    WHERE x."applicationId" = a."id" AND x."organizationId" = a."organizationId" AND xb."type"::text = ${type} AND x."result" <> 'FAILED')`,
];
const COLUMNS = Prisma.sql`a."id" AS "applicationId", s."registrationId", s."fullName", s."phone", coalesce(s."email", u."email") AS "email",
  c."name" AS "college", ${STATUS} AS "status", m."id" AS "examBatchId", m."memberId", m."name" AS "examName", m."type"::text AS "examType", m."examAt"`;

const page = async (organizationId: string, matching: Prisma.Sql, query: { page: number; pageSize: number }) =>
  tenantTransaction(organizationId, async (tx) => {
    const [count] = await tx.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS "total" ${FROM} ${matching}`;
    const rows = await tx.$queryRaw<ExamStudentRow[]>`
      SELECT ${COLUMNS} ${FROM} ${matching} ORDER BY s."fullName", a."id" LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
    return { rows, total: count?.total ?? 0 };
  });

export const listExamStudents = (organizationId: string, query: z.infer<typeof studentListSchema>) =>
  page(organizationId, where(organizationId, [...search(query.search), ...(query.status ? [Prisma.sql`${STATUS} = ${query.status}`] : [])]), query);
export const listEligible = (organizationId: string, query: z.infer<typeof eligibleSchema>) =>
  page(organizationId, where(organizationId, [...search(query.search), ...eligible(query.type)]), query);
export const countEligible = async (tx: PrismaClient, organizationId: string, type: ExamType, applicationIds: string[]) => {
  const [row] = await tx.$queryRaw<Array<{ total: number }>>`
    SELECT count(*)::int AS "total" ${FROM} ${where(organizationId, [...eligible(type), Prisma.sql`a."id" IN (${Prisma.join(applicationIds)})`])}`;
  return row?.total ?? 0;
};

export const examSummary = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const rows = await tx.$queryRaw<Array<{ status: ExamStatus; total: number }>>`
      SELECT ${STATUS} AS "status", count(*)::int AS "total" ${FROM} ${where(organizationId)} GROUP BY 1`;
    const of = (status: ExamStatus) => rows.find((row) => row.status === status)?.total ?? 0;
    return { pending: of("PENDING"), scheduled: of("SCHEDULED"), passed: of("PASSED"), failed: of("FAILED") };
  });

export const listExamBatches = (organizationId: string, query: z.infer<typeof batchListSchema>) =>
  tenantTransaction(organizationId, async (tx) => {
    const filter = {
      organizationId,
      ...(query.type ? { type: query.type } : {}),
      ...(query.search ? { name: { contains: query.search, mode: "insensitive" as const } } : {}),
    };
    const total = await tx.examBatch.count({ where: filter });
    const batches = await tx.examBatch.findMany({
      where: filter,
      orderBy: [{ examAt: "desc" }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true, name: true, type: true, examAt: true, meetingUrl: true,
        students: { select: { result: true, emailSentAt: true, whatsappOpenedAt: true } },
      },
    });
    return {
      total,
      rows: batches.map(({ students, ...batch }) => ({
        ...batch,
        students: students.length,
        informed: students.filter(({ emailSentAt, whatsappOpenedAt }) => emailSentAt || whatsappOpenedAt).length,
        passed: students.filter(({ result }) => result === "PASSED").length,
        failed: students.filter(({ result }) => result === "FAILED").length,
      })),
    };
  });

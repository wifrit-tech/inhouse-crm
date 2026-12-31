import { z } from "zod";
import { DOCUMENT_STATUSES, LEVEL_TABS, OVERALL_STATUSES, type LevelTab, type VerificationLevel } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { idList, oneOf } from "../batches/filters.js";
import { studentWhere } from "../consultancy/filters.js";
import type { DocumentUser } from "./access.js";

const day = z.string().date().optional();
const common = {
  search: z.string().trim().max(100).optional(),
  branchIds: idList,
  /** Course names, as written on the lead. */
  courses: z.string().transform((value, ctx) => {
    try {
      return z.array(z.string().max(200)).max(200).parse(JSON.parse(value));
    } catch {
      ctx.addIssue({ code: "custom", message: "Not a list" });
      return z.NEVER;
    }
  }).optional(),
  batchIds: idList,
  typeIds: idList,
  /** Whole days in India: of the upload in the lists of documents, of the registration in the lists of students. */
  from: day,
  to: day,
  sort: z.string().max(40).optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
};
const studentFields = {
  ...common,
  overall: z.enum(OVERALL_STATUSES).optional(),
  /** Students with a required document in this state, or with one of `typeIds`. PENDING and REJECTED mean either level. */
  documentStatus: z.enum([...DOCUMENT_STATUSES, "PENDING", "REJECTED"]).optional(),
};
const paged = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
const file = { format: z.enum(["xlsx", "csv", "pdf"]), columns: idList };

export const studentListQuery = z.object({ ...studentFields, ...paged }).strict();
export const studentExportQuery = z.object({ ...studentFields, ...file }).strict();
export const typeReportQuery = z.object(studentFields).strict();
/** `status` is one of the buttons of the level. */
const levelQueries = (level: VerificationLevel) => {
  const fields = { ...common, status: z.enum(LEVEL_TABS[level]).optional() };
  return { list: z.object({ ...fields, ...paged }).strict(), export: z.object({ ...fields, ...file }).strict() };
};
export const LEVEL_QUERIES = { 1: levelQueries(1), 2: levelQueries(2) };
export type StudentFilters = z.infer<typeof typeReportQuery>;
export type LevelFilters = z.infer<z.ZodObject<typeof common>> & { status?: LevelTab | undefined };

export const inList = (column: Prisma.Sql, values: readonly string[]) =>
  values.length ? Prisma.sql`${column} IN (${Prisma.join([...values])})` : Prisma.sql`false`;
/** Dates are stored in UTC, and staff choose whole days in India. */
export const uploadedBetween = (from: string | undefined, to: string | undefined) => [
  ...(from ? [Prisma.sql`d."createdAt" >= ${from}::date - interval '330 minutes'`] : []),
  ...(to ? [Prisma.sql`d."createdAt" < ${to}::date + interval '1 day' - interval '330 minutes'`] : []),
];

/** The newest batch the student is in. `s` is the student of the outer query. */
const CURRENT_BATCH = Prisma.sql`SELECT bs."batchId" FROM "BatchStudent" bs
  WHERE bs."organizationId" = s."organizationId" AND bs."studentId" = s."id" AND bs."cancelledAt" IS NULL
  ORDER BY bs."assignedAt" DESC LIMIT 1`;
export const BATCH_NAME = Prisma.sql`(SELECT b."name" FROM "Batch" b WHERE b."organizationId" = s."organizationId" AND b."id" = (${CURRENT_BATCH}))`;
export const COURSE = Prisma.sql`nullif(btrim(l."course"), '')`;

/** Active students this person may reach. `reachableStudents` in access.ts is the same rule for Prisma, so change both together. */
export const documentStudentWhere = (
  user: DocumentUser,
  { search, branchIds, courses, batchIds, from, to }: Partial<StudentFilters>,
  only: Prisma.Sql[] = [],
) =>
  studentWhere(user, { search, branchIds, registeredFrom: from, registeredTo: to, order: "asc" }, undefined, [
    Prisma.sql`s."cancelledAt" IS NULL`,
    ...(user.branchIds ? [inList(Prisma.sql`s."branchId"`, user.branchIds)] : []),
    ...oneOf(COURSE, courses),
    ...(batchIds?.length ? [Prisma.sql`(${CURRENT_BATCH}) IN (${Prisma.join(batchIds)})`] : []),
    ...only,
  ]);

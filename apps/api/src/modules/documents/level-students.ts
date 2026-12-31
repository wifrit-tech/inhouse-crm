import {
  LEVEL_DOCUMENTS,
  LEVEL_TABS,
  RESTRICTED_DOCUMENT_TYPES,
  studentLevelStatusOf,
  type LevelTab,
  type StudentLevelStatus,
  type VerificationLevel,
} from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { orderBy } from "../batches/filters.js";
import { STUDENT_FROM, type Slice } from "../consultancy/student-list.js";
import type { DocumentStaff } from "./access.js";
import { BATCH_NAME, COURSE, documentStudentWhere, uploadedBetween, type LevelFilters } from "./filters.js";
import { CURRENT, hasVerification, inList, ORIGINAL, readTypes, requiredIds } from "./progress.js";

export interface LevelStudentRow {
  studentId: string;
  registrationId: string;
  fullName: string;
  course: string | null;
  batch: string | null;
  branch: string;
  counsellor: string | null;
  /** The oldest upload that is waiting. When nothing waits, the newest upload. */
  uploadedAt: Date;
  /** Documents of the student in this level. In Verification 2, only those that passed Verification 1. */
  total: number;
  reviewed: number;
  approved: number;
  status: StudentLevelStatus;
}

/** A document `d` with its type `t`. */
export const LEVEL_FROM = Prisma.sql`"StudentDocument" d
  LEFT JOIN "LookupValue" t ON t."id" = d."docTypeId" AND t."organizationId" = d."organizationId"`;
/** The current documents this person may see in a level. */
export const inLevel = (user: DocumentStaff, level: VerificationLevel) =>
  Prisma.sql`${CURRENT} AND ${hasVerification(Object.values(LEVEL_DOCUMENTS[level]).flat())}${
    user.canViewHiv ? Prisma.empty : Prisma.sql` AND coalesce(t."code", '') NOT IN (${Prisma.join([...RESTRICTED_DOCUMENT_TYPES])})`
  }`;

/** One row for each student with a document in the level. The numbers count all their documents, and `hit...` only those the filters ask for. */
const perStudent = (user: DocumentStaff, level: VerificationLevel, required: readonly string[], { typeIds, from, to }: LevelFilters, studentId?: string) => {
  const { PENDING, APPROVED, REJECTED } = LEVEL_DOCUMENTS[level];
  const match = Prisma.join([Prisma.sql`true`, ...(typeIds?.length ? [inList(Prisma.sql`d."docTypeId"`, typeIds)] : []), ...uploadedBetween(from, to)], " AND ");
  const number = (condition: Prisma.Sql) => Prisma.sql`(count(*) FILTER (WHERE ${condition}))::int`;
  return Prisma.sql`SELECT d."studentId",
      ${number(hasVerification(PENDING))} AS "pending", ${number(hasVerification(APPROVED))} AS "approved", ${number(hasVerification(REJECTED))} AS "rejected",
      min(d."createdAt") FILTER (WHERE ${hasVerification(PENDING)}) AS "waitingSince", max(d."createdAt") AS "lastUpload",
      ${number(Prisma.sql`${ORIGINAL} AND ${inList(Prisma.sql`d."docTypeId"`, required)}`)} AS "required",
      ${number(match)} AS "hits", ${number(Prisma.sql`${hasVerification(PENDING)} AND ${match}`)} AS "hitPending",
      ${number(Prisma.sql`${hasVerification(APPROVED)} AND ${match}`)} AS "hitApproved", ${number(Prisma.sql`${hasVerification(REJECTED)} AND ${match}`)} AS "hitRejected"
    FROM ${LEVEL_FROM}
    WHERE d."organizationId" = ${user.organizationId} ${studentId ? Prisma.sql`AND d."studentId" = ${studentId}` : Prisma.empty} AND ${inLevel(user, level)}
    GROUP BY d."studentId"`;
};

/**
 * Which students a button shows. A chosen document type and the button must be true for the same document. Without a type,
 * APPROVED and AWAITING_V1 are the student's status, by the rule of `studentLevelStatusOf` in `@crm/shared`.
 */
const tabCondition = (level: VerificationLevel, tab: LevelTab | undefined, required: number, byType: boolean) => {
  const allApproved = Prisma.sql`p."approved" > 0 AND p."pending" = 0 AND p."rejected" = 0`;
  const requiredPassed = level === 1 ? Prisma.sql`true` : Prisma.sql`p."required" >= ${required}::int`;
  if (tab === "PENDING") return Prisma.sql`p."hitPending" > 0`;
  if (tab === "REJECTED") return Prisma.sql`p."hitRejected" > 0`;
  if (tab === "APPROVED") return byType ? Prisma.sql`p."hitApproved" > 0` : Prisma.sql`(p."hits" > 0 AND ${allApproved} AND ${requiredPassed})`;
  if (tab === "AWAITING_V1") return Prisma.sql`(p."hits" > 0 AND ${allApproved} AND NOT ${requiredPassed})`;
  return Prisma.sql`p."hits" > 0`;
};

/** One row for each student of a level, the longest waiting first. The counts follow every filter except the button. */
export const readLevelStudents = async (
  tx: Prisma.TransactionClient,
  user: DocumentStaff,
  level: VerificationLevel,
  filters: LevelFilters,
  slice: Slice,
  studentId?: string,
) => {
  const required = requiredIds(await readTypes(tx, user.organizationId, user.canViewHiv));
  const students = Prisma.sql`"p" AS MATERIALIZED (${perStudent(user, level, required, filters, studentId)})`;
  const from = Prisma.sql`${STUDENT_FROM} JOIN "p" ON p."studentId" = s."id"`;
  const where = (only: Prisma.Sql[] = []) => documentStudentWhere(user, { ...filters, from: undefined, to: undefined }, only);
  const shows = (tab?: LevelTab) => tabCondition(level, tab, required.length, Boolean(filters.typeIds?.length));
  const [found] = await tx.$queryRaw<Array<Partial<Record<LevelTab | "ALL", number>>>>`
    WITH ${students} SELECT ${Prisma.join([
      // The names come from the fixed list of buttons, never from input.
      ...LEVEL_TABS[level].map((tab) => Prisma.sql`(count(*) FILTER (WHERE ${shows(tab)}))::int AS ${Prisma.raw(`"${tab}"`)}`),
      Prisma.sql`(count(*) FILTER (WHERE ${shows()}))::int AS "ALL"`,
    ])} ${from} ${where()}`;
  const counts = found ?? {};
  const sort = {
    uploadedAt: [Prisma.sql`p."waitingSince"`, Prisma.sql`p."lastUpload"`],
    fullName: [Prisma.sql`s."fullName"`],
    registrationId: [Prisma.sql`s."registrationId"`],
    branch: [Prisma.sql`br."branchName"`],
    counsellor: [Prisma.sql`co."name"`],
    course: [COURSE],
  };
  // The page is chosen first, so the batches are read only for its rows.
  const rows = await tx.$queryRaw<Array<Omit<LevelStudentRow, "status" | "reviewed"> & { pending: number; rejected: number; required: number }>>`
    WITH ${students}, "page" AS MATERIALIZED (
      SELECT s."id", row_number() OVER (ORDER BY ${orderBy(sort, { sort: filters.sort, order: filters.order }, Prisma.sql`p."waitingSince" ASC NULLS LAST, p."lastUpload", s."id"`)}) AS "position"
      ${from} ${where([shows(filters.status)])}
      ORDER BY "position" LIMIT ${slice.limit} OFFSET ${slice.offset}
    )
    SELECT s."id" AS "studentId", s."registrationId", s."fullName", ${COURSE} AS "course", ${BATCH_NAME} AS "batch", br."branchName" AS "branch",
      co."name" AS "counsellor", coalesce(p."waitingSince", p."lastUpload") AS "uploadedAt",
      p."pending" + p."approved" + p."rejected" AS "total", p."pending", p."approved", p."rejected", p."required"
    ${from} JOIN "page" ON "page"."id" = s."id"
    WHERE s."organizationId" = ${user.organizationId}
    ORDER BY "page"."position"`;
  return {
    counts,
    total: counts[filters.status ?? "ALL"] ?? 0,
    rows: rows.map(({ pending, rejected, required: passed, ...row }): LevelStudentRow => ({
      ...row,
      reviewed: row.approved + rejected,
      status: studentLevelStatusOf(level, { pending, approved: row.approved, rejected }, passed >= required.length),
    })),
  };
};

/** The list of work of a level, and its report. */
export const listLevelStudents = (user: DocumentStaff, level: VerificationLevel, filters: LevelFilters, slice: Slice) =>
  tenantTransaction(user.organizationId, (tx) => readLevelStudents(tx, user, level, filters, slice));

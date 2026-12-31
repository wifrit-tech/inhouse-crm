import { overallStatusOf, type DocumentStatus, type DocumentVerification, type OverallStatus } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { COLLEGE, readStudentPage, STUDENT_FROM, type ConsultancyPerson, type Slice } from "../consultancy/student-list.js";
import type { DocumentStaff } from "./access.js";
import { BATCH_NAME, COURSE, documentStudentWhere, type StudentFilters } from "./filters.js";
import { documentConditions, overallStatus, readTypes, statusByType } from "./progress.js";

export interface DocumentStudentRow extends ConsultancyPerson {
  college: string | null;
  course: string | null;
  batch: string | null;
  /** The state of each document type, by its ID. */
  documents: Record<string, DocumentStatus>;
  overall: OverallStatus;
}

export const documentTypes = (user: DocumentStaff) =>
  tenantTransaction(user.organizationId, (tx) => readTypes(tx, user.organizationId, user.canViewHiv));

/** Student-wise report: every active student with the state of each document and the overall status. */
export const listDocumentStudents = (user: DocumentStaff, filters: StudentFilters, slice: Slice) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const types = await readTypes(tx, user.organizationId, user.canViewHiv);
    const { rows, total } = await readStudentPage<
      ConsultancyPerson & Pick<DocumentStudentRow, "college" | "course" | "batch"> & { found: Record<string, DocumentVerification> }
    >(tx, user, { search: filters.search, sort: filters.sort, order: filters.order }, slice, {
      from: STUDENT_FROM,
      where: documentStudentWhere(user, filters, documentConditions(types, filters)),
      sort: { college: [COLLEGE], course: [COURSE], overall: [overallStatus(types)] },
      columns: Prisma.sql`${COLLEGE} AS "college", ${COURSE} AS "course", ${BATCH_NAME} AS "batch", ${statusByType(types)} AS "found"`,
    });
    return {
      total,
      rows: rows.map(({ found, ...row }): DocumentStudentRow => {
        const documents = Object.fromEntries(types.map(({ id }) => [id, found[id] ?? ("NOT_UPLOADED" as const)]));
        return { ...row, documents, overall: overallStatusOf(types.filter(({ required }) => required).map(({ id }) => documents[id]!)) };
      }),
    };
  });

/** Names for the filters: only branches, courses and batches of students this person can see. */
export const documentReferenceData = (user: DocumentStaff) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user, where = documentStudentWhere(user, {});
    const branches = await tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT DISTINCT br."id", br."branchName" AS "name" ${STUDENT_FROM} ${where} ORDER BY "name", br."id"`;
    const courses = await tx.$queryRaw<Array<{ name: string }>>`
      SELECT DISTINCT ${COURSE} AS "name" ${STUDENT_FROM} ${where} AND ${COURSE} IS NOT NULL ORDER BY "name" LIMIT 500`;
    const batches = await tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT DISTINCT b."id", b."name", b."departureDate" ${STUDENT_FROM}
      JOIN "BatchStudent" bs ON bs."studentId" = s."id" AND bs."organizationId" = s."organizationId" AND bs."cancelledAt" IS NULL
      JOIN "Batch" b ON b."id" = bs."batchId" AND b."organizationId" = bs."organizationId"
      ${where} ORDER BY b."departureDate" DESC, b."name"`;
    return {
      branches,
      courses: courses.map(({ name }) => name),
      batches: batches.map(({ id, name }) => ({ id, name })),
      types: await readTypes(tx, organizationId, user.canViewHiv),
    };
  });

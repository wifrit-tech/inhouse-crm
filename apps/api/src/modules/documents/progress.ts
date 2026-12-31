import { DOCUMENT_VERIFICATIONS, REQUIRED_DOCUMENT_TYPES, RESTRICTED_DOCUMENT_TYPES, type DocumentVerification } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { inList, type StudentFilters } from "./filters.js";

type Tx = Prisma.TransactionClient;

/** The organization's own document types: first the required ones, then the others. A type that is switched off is not asked for. */
export const readTypes = async (tx: Tx, organizationId: string, canViewHiv: boolean) => {
  const rows = await tx.lookupValue.findMany({
    where: {
      organizationId,
      category: "student_document_type",
      isActive: true,
      ...(canViewHiv ? {} : { code: { notIn: [...RESTRICTED_DOCUMENT_TYPES] } }),
    },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { id: true, code: true, label: true },
  });
  const types = rows.map((row) => ({ ...row, required: REQUIRED_DOCUMENT_TYPES.includes(row.code) }));
  return [...types.filter(({ required }) => required), ...types.filter(({ required }) => !required)];
};
export type DocumentType = Awaited<ReturnType<typeof readTypes>>[number];
export const requiredIds = (types: readonly DocumentType[]) => types.filter(({ required }) => required).map(({ id }) => id);

const anyOf = (statuses: readonly DocumentVerification[]) =>
  Prisma.sql`d."verification" IN (${Prisma.join(statuses.map((status) => Prisma.sql`${status}::"StudentDocumentVerification"`))})`;
/** The current file of each type. A translation is not the document itself. */
export const CURRENT = Prisma.sql`d."verification" IS NOT NULL AND d."replacedAt" IS NULL`;
export const ORIGINAL = Prisma.sql`d."kind" <> 'TRANSLATION'`;
const ofStudent = (typeIds: readonly string[]) => Prisma.sql`FROM "StudentDocument" d
  WHERE d."organizationId" = s."organizationId" AND d."studentId" = s."id" AND ${CURRENT} AND ${ORIGINAL} AND ${inList(Prisma.sql`d."docTypeId"`, typeIds)}`;

/** `overallStatusOf` in `@crm/shared` is the same rule for one student. `s` is the student of the outer query. */
export const overallStatus = (types: readonly DocumentType[]) => {
  const required = requiredIds(types);
  return Prisma.sql`(SELECT CASE
    WHEN count(*) FILTER (WHERE ${anyOf(["PENDING_V2", "REJECTED_V2"])}) > 0 THEN 'SECOND_NOT_DONE'
    WHEN count(*) FILTER (WHERE ${anyOf(["VERIFIED"])}) >= ${Math.max(1, required.length)}::int THEN 'DONE'
    ELSE 'FIRST_NOT_DONE' END ${ofStudent(required)})`;
};
/** The state of every document the student has, by type. */
export const statusByType = (types: readonly DocumentType[]) =>
  Prisma.sql`(SELECT coalesce(json_object_agg(d."docTypeId", d."verification"), '{}'::json) ${ofStudent(types.map(({ id }) => id))})`;

/**
 * Conditions of the student lists on their documents. Missing files are counted for one student at a time with the index,
 * on purpose: with NOT IN or NOT EXISTS, PostgreSQL reads all files again for every student.
 */
export const documentConditions = (types: readonly DocumentType[], { overall, documentStatus, typeIds }: Partial<StudentFilters>) => {
  const chosen = types.filter(({ id, required }) => (typeIds?.length ? typeIds.includes(id) : required)).map(({ id }) => id);
  const statuses: readonly DocumentVerification[] =
    documentStatus === "PENDING" ? ["PENDING_V1", "PENDING_V2"]
      : documentStatus === "REJECTED" ? ["REJECTED_V1", "REJECTED_V2"]
        : DOCUMENT_VERIFICATIONS.filter((status) => status === documentStatus);
  return [
    ...(overall ? [Prisma.sql`${overallStatus(types)} = ${overall}`] : []),
    ...(documentStatus === "NOT_UPLOADED" ? [Prisma.sql`(SELECT count(*) ${ofStudent(chosen)}) < ${chosen.length}::int`] : []),
    ...(statuses.length ? [Prisma.sql`(SELECT count(*) FILTER (WHERE ${anyOf(statuses)}) ${ofStudent(chosen)}) > 0`] : []),
    // A type alone means the students who have such a document.
    ...(typeIds?.length && !documentStatus ? [Prisma.sql`(SELECT count(*) ${ofStudent(chosen)}) > 0`] : []),
  ];
};
export { anyOf as hasVerification, inList };

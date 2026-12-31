import { DOCUMENT_STEPS, REJECTED_DOCUMENT_CODES, VERIFIED_DOCUMENT_CODES, type DocumentProgressStatus, type DocumentStepId } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

export const inList = (column: Prisma.Sql, values: readonly string[]) =>
  values.length ? Prisma.sql`${column} IN (${Prisma.join([...values])})` : Prisma.sql`false`;

/** The organization's own document types and statuses, arranged by the steps in `@crm/shared`. */
export const readCatalog = async (tx: Tx, organizationId: string) => {
  const rows = await tx.lookupValue.findMany({
    where: {
      organizationId,
      // An old document can still have a status that was switched off later. A type that is switched off is not asked for.
      OR: [{ category: "student_document_type", isActive: true }, { category: "student_document_status" }],
    },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { id: true, category: true, code: true, label: true },
  });
  const types = rows.filter(({ category }) => category === "student_document_type");
  const statusIds = (codes: readonly string[]) =>
    rows.filter(({ category, code }) => category === "student_document_status" && codes.includes(code)).map(({ id }) => id);
  return {
    types,
    steps: DOCUMENT_STEPS.map(({ id, label, types: codes }) => ({
      id,
      label,
      types: (codes as readonly string[]).flatMap((code) => types.filter((type) => type.code === code)),
    })),
    verifiedIds: statusIds(VERIFIED_DOCUMENT_CODES),
    rejectedIds: statusIds(REJECTED_DOCUMENT_CODES),
  };
};
export type DocumentCatalog = Awaited<ReturnType<typeof readCatalog>>;

const idsOf = (items: ReadonlyArray<{ id: string }>) => items.map(({ id }) => id);
/** The documents counted for one step, or for all steps together. */
export const countedTypeIds = (catalog: DocumentCatalog, step?: DocumentStepId) =>
  catalog.steps.filter(({ id }) => !step || id === step).flatMap(({ types }) => idsOf(types));

/**
 * The newest file of each type, because a new upload replaces the earlier one. A translation is not the document itself.
 * `currentDocuments` in student-detail.ts is the same rule for one student. The IDs are only grouped, so they are compared
 * byte by byte ("C"), which takes half the time of comparing them by language rules.
 */
export const newestDocuments = (organizationId: string, typeIds: readonly string[], student: Prisma.Sql = Prisma.empty) => Prisma.sql`
  SELECT DISTINCT ON (d."studentId" COLLATE "C", d."docTypeId" COLLATE "C") d."studentId", d."docTypeId", d."statusId"
  FROM "StudentDocument" d
  WHERE d."organizationId" = ${organizationId} AND ${inList(Prisma.sql`d."docTypeId"`, typeIds)} AND d."kind" <> 'TRANSLATION' ${student}
  ORDER BY d."studentId" COLLATE "C", d."docTypeId" COLLATE "C", d."createdAt" DESC, d."id" DESC`;

/** Read for each student of a page only. `s` is the student of the outer query. */
const ofStudent = (organizationId: string, typeIds: readonly string[]) =>
  Prisma.sql`(${newestDocuments(organizationId, typeIds, Prisma.sql`AND d."studentId" = s."id"`)}) n`;
export const progressColumns = (organizationId: string, catalog: DocumentCatalog, typeIds: readonly string[]) => Prisma.sql`
  (SELECT json_build_object('uploaded', count(*)::int, 'verified', (count(*) FILTER (WHERE ${inList(Prisma.sql`n."statusId"`, catalog.verifiedIds)}))::int)
    FROM ${ofStudent(organizationId, typeIds)}) AS "progress"`;
export const progressSort = (organizationId: string, catalog: DocumentCatalog, typeIds: readonly string[]) => ({
  uploaded: [Prisma.sql`(SELECT count(*) FROM ${ofStudent(organizationId, typeIds)})`],
  verified: [
    Prisma.sql`(SELECT count(*) FROM ${ofStudent(organizationId, typeIds)} WHERE ${inList(Prisma.sql`n."statusId"`, catalog.verifiedIds)})`,
  ],
});

/** Students with a file, by how many of these types are verified. Built once for the whole list, not per student. */
const byVerified = (organizationId: string, catalog: DocumentCatalog, typeIds: readonly string[], condition: Prisma.Sql) => Prisma.sql`s."id" IN (
  SELECT n."studentId" FROM (${newestDocuments(organizationId, typeIds)}) n
  GROUP BY n."studentId" HAVING count(*) FILTER (WHERE ${inList(Prisma.sql`n."statusId"`, catalog.verifiedIds)}) ${condition})`;

/**
 * `documentProgressStatus` in `@crm/shared` is the same rule for one row. Students without a file are counted one by one with
 * the index, on purpose: with NOT IN or NOT EXISTS, PostgreSQL reads all files again for every student.
 */
export const hasStatus = (organizationId: string, catalog: DocumentCatalog, typeIds: readonly string[], status: DocumentProgressStatus) =>
  status === "NOT_UPLOADED"
    ? Prisma.sql`(SELECT count(*) FROM "StudentDocument" d
        WHERE d."organizationId" = ${organizationId} AND d."studentId" = s."id" AND ${inList(Prisma.sql`d."docTypeId"`, typeIds)} AND d."kind" <> 'TRANSLATION') = 0`
    : byVerified(organizationId, catalog, typeIds, status === "COMPLETED" ? Prisma.sql`>= ${typeIds.length}::int` : Prisma.sql`< ${typeIds.length}::int`);

/** Step 1 lists every student. A later step lists those whose earlier steps are complete. */
export const reachedStep = (organizationId: string, catalog: DocumentCatalog, step?: DocumentStepId) => {
  const earlier = catalog.steps.slice(0, Math.max(0, catalog.steps.findIndex(({ id }) => id === step)));
  const typeIds = earlier.flatMap(({ types }) => idsOf(types));
  return typeIds.length ? [hasStatus(organizationId, catalog, typeIds, "COMPLETED")] : [];
};

import { DOCUMENT_VERIFICATIONS, type DocumentStatus } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { STUDENT_FROM } from "../consultancy/student-list.js";
import type { DocumentStaff } from "./access.js";
import { documentStudentWhere, inList, type StudentFilters } from "./filters.js";
import { CURRENT, documentConditions, hasVerification, ORIGINAL, readTypes } from "./progress.js";

export interface TypeCounts {
  typeId: string;
  name: string;
  required: boolean;
  counts: Record<DocumentStatus, number>;
}

/** Document-wise report: for each type, how many of the students stand in each state. `typeIds` chooses the rows, not the students. */
export const typeReport = (user: DocumentStaff, { typeIds, documentStatus, ...filters }: StudentFilters) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const all = await readTypes(tx, organizationId, user.canViewHiv);
    const types = typeIds?.length ? all.filter(({ id }) => typeIds.includes(id)) : all;
    const where = documentStudentWhere(user, filters, documentConditions(all, { overall: filters.overall, documentStatus }));
    const [count] = await tx.$queryRaw<Array<{ students: number }>>`SELECT count(*)::int AS "students" ${STUDENT_FROM} ${where}`;
    const students = count?.students ?? 0;
    const rows = await tx.$queryRaw<Array<{ typeId: string } & Record<string, number>>>`
      SELECT d."docTypeId" AS "typeId", ${Prisma.join(
        // The names come from the fixed list of states, never from input.
        DOCUMENT_VERIFICATIONS.map((status) => Prisma.sql`(count(*) FILTER (WHERE ${hasVerification([status])}))::int AS ${Prisma.raw(`"${status}"`)}`),
      )}
      ${STUDENT_FROM} JOIN "StudentDocument" d ON d."studentId" = s."id" AND d."organizationId" = s."organizationId"
        AND ${CURRENT} AND ${ORIGINAL} AND ${inList(Prisma.sql`d."docTypeId"`, types.map(({ id }) => id))}
      ${where} GROUP BY d."docTypeId"`;
    const byType = new Map(rows.map((row) => [row.typeId, row]));
    return {
      students,
      documents: types.map(({ id, label, required }): TypeCounts => {
        const found = byType.get(id);
        const counted = Object.fromEntries(DOCUMENT_VERIFICATIONS.map((status) => [status, found?.[status] ?? 0])) as Record<DocumentStatus, number>;
        const uploaded = Object.values(counted).reduce((sum, value) => sum + value, 0);
        return { typeId: id, name: label, required, counts: { ...counted, NOT_UPLOADED: students - uploaded } };
      }),
    };
  });

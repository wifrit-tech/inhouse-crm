import {
  documentProgressStatus,
  type DocumentProgress,
  type DocumentProgressStatus,
} from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import {
  COLLEGE,
  readStudentPage,
  STUDENT_FROM,
  type ConsultancyPerson,
  type Slice,
} from "../consultancy/student-list.js";
import type { DocumentUser } from "./access.js";
import { documentStudentWhere, type DocumentFilters } from "./filters.js";
import {
  countedTypeIds,
  hasStatus,
  progressColumns,
  progressSort,
  reachedStep,
  readCatalog,
} from "./progress.js";

export interface DocumentStudentRow extends ConsultancyPerson {
  college: string | null;
  progress: DocumentProgress;
  status: DocumentProgressStatus;
}

/** Active students of a step, or all of them, with how many of its documents are uploaded and verified. */
export const listDocumentStudents = (
  user: DocumentUser,
  filters: DocumentFilters,
  slice: Slice,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const catalog = await readCatalog(tx, organizationId);
    const typeIds = countedTypeIds(catalog, filters.step);
    const { rows, total } = await readStudentPage<
      ConsultancyPerson &
        Pick<DocumentStudentRow, "college"> & {
          progress: Omit<DocumentProgress, "required">;
        }
    >(
      tx,
      user,
      { search: filters.search, sort: filters.sort, order: filters.order },
      slice,
      {
        from: STUDENT_FROM,
        where: documentStudentWhere(user, filters, [
          ...reachedStep(organizationId, catalog, filters.step),
          ...(filters.status
            ? [hasStatus(organizationId, catalog, typeIds, filters.status)]
            : []),
        ]),
        sort: {
          college: [COLLEGE],
          ...progressSort(organizationId, catalog, typeIds),
        },
        columns: Prisma.sql`${COLLEGE} AS "college", ${progressColumns(organizationId, catalog, typeIds)}`,
      },
    );
    return {
      total,
      rows: rows.map((row): DocumentStudentRow => {
        const progress = { ...row.progress, required: typeIds.length };
        return { ...row, progress, status: documentProgressStatus(progress) };
      }),
    };
  });

/** Branches for the filter: only those of students this person can see. */
export const documentReferenceData = (user: DocumentUser) =>
  tenantTransaction(user.organizationId, async (tx) => ({
    branches: await tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT DISTINCT br."id", br."branchName" AS "name" ${STUDENT_FROM} ${documentStudentWhere(user, {})} ORDER BY "name", br."id"`,
  }));

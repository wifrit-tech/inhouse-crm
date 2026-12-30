import { z } from "zod";
import { DOCUMENT_PROGRESS_STATUSES, DOCUMENT_STEPS, type DocumentStepId } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { idList } from "../batches/filters.js";
import { studentWhere } from "../consultancy/filters.js";
import type { DocumentUser } from "./access.js";
import { inList } from "./progress.js";

const stepIds = DOCUMENT_STEPS.map(({ id }) => id) as [DocumentStepId, ...DocumentStepId[]];
const filterFields = {
  /** Left out for All Student List. */
  step: z.enum(stepIds).optional(),
  search: z.string().trim().max(100).optional(),
  branchIds: idList,
  status: z.enum(DOCUMENT_PROGRESS_STATUSES).optional(),
  sort: z.string().max(40).optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
};
export const documentListQuery = z
  .object({
    ...filterFields,
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const documentExportQuery = z
  .object({ ...filterFields, format: z.enum(["xlsx", "csv", "pdf"]), columns: idList })
  .strict();
export type DocumentFilters = Omit<z.infer<typeof documentListQuery>, "page" | "pageSize">;

export const documentReportQuery = z.object({ branchIds: idList }).strict();
export const stepReportQuery = z.object({ branchIds: idList, groupBy: z.enum(["branch", "counsellor"]).default("branch") }).strict();

/** Active students this person may reach. `reachableStudents` in access.ts is the same rule for Prisma, so change both together. */
export const documentStudentWhere = (
  user: DocumentUser,
  { search, branchIds }: Pick<DocumentFilters, "search" | "branchIds">,
  only: Prisma.Sql[] = [],
) =>
  studentWhere(user, { search, branchIds, order: "asc" }, undefined, [
    Prisma.sql`s."cancelledAt" IS NULL`,
    ...(user.branchIds ? [inList(Prisma.sql`s."branchId"`, user.branchIds)] : []),
    ...only,
  ]);

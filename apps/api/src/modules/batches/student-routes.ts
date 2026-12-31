import type { Request, Router } from "express";
import type { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { asyncRoute } from "../admissions/route-support.js";
import { sendStoredFile } from "../student/stored-file.js";
import { BATCH_VIEW, batchUser, type BatchAction } from "./access.js";
import { exportList, type ExportList } from "./export.js";
import { batchExportQuerySchema, batchListQuerySchema } from "./filters.js";
import { addLuggage } from "./luggage.js";
import {
  addStudents,
  batchFileKindSchema,
  batchStudentsSchema,
  findBatchStudentFile,
  removeStudents,
} from "./service.js";
import {
  listBatchStudents,
  listEligibleStudents,
  type StudentList,
} from "./student-list.js";

export const parseQuery = <T extends z.ZodType>(
  schema: T,
  req: Request,
): z.infer<T> => {
  const parsed = schema.safeParse(req.query);
  if (!parsed.success)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Some filters are not valid. Clear the filters and try again.",
    );
  return parsed.data;
};
export const pageMeta = (
  total: number,
  { page, pageSize }: { page: number; pageSize: number },
) => ({
  page,
  pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / pageSize)),
});
const parseStudentIds = (req: Request) => {
  const parsed = batchStudentsSchema.safeParse(req.body);
  if (!parsed.success)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Select between 1 and 100 students.",
    );
  return parsed.data.studentIds;
};

/** Batch Apply shows students who are not in a batch yet, so its list and its export need that permission. */
const LIST_ACTIONS: Record<ExportList, readonly BatchAction[]> = {
  batches: [],
  apply: ["batches:apply"],
  assigned: [],
  final: [],
};

export const registerBatchStudentRoutes = (router: Router) => {
  for (const list of [
    "apply",
    "assigned",
    "final",
  ] as const satisfies readonly StudentList[])
    router.get(
      `/students/${list}`,
      withTenant(BATCH_VIEW),
      asyncRoute(async (req, res) => {
        const a = await batchUser(req, ...LIST_ACTIONS[list]);
        const query = parseQuery(batchListQuerySchema, req);
        const { rows, total } = await listBatchStudents(
          a.organizationId,
          list,
          query,
          { limit: query.pageSize, offset: (query.page - 1) * query.pageSize },
        );
        sendResponse(
          res,
          200,
          "Students retrieved.",
          rows,
          pageMeta(total, query),
        );
      }),
    );

  router.get(
    "/students/:studentId/files/:kind",
    withTenant(BATCH_VIEW),
    asyncRoute(async (req, res) => {
      const a = await batchUser(req);
      const kind = batchFileKindSchema.safeParse(req.params.kind);
      const fileKey = kind.success
        ? await findBatchStudentFile(
            a.organizationId,
            String(req.params.studentId),
            kind.data,
          )
        : null;
      if (!fileKey)
        throw new ApiError(
          404,
          "NOT_FOUND",
          "This file is not available. It may not be uploaded yet, or the student is no longer in a batch.",
        );
      await sendStoredFile(res, fileKey);
    }),
  );

  for (const list of [
    "batches",
    "apply",
    "assigned",
    "final",
  ] as const satisfies readonly ExportList[])
    router.get(
      `/export/${list}`,
      withTenant(BATCH_VIEW),
      asyncRoute(async (req, res) => {
        const a = await batchUser(req, "batches:export", ...LIST_ACTIONS[list]);
        const { format, columns, ...filters } = parseQuery(
          batchExportQuerySchema,
          req,
        );
        const file = await exportList(
          a.organizationId,
          list,
          filters,
          format,
          columns,
        );
        res
          .set({
            "Content-Type": file.contentType,
            "Content-Disposition": `attachment; filename="${file.fileName}"`,
            "Cache-Control": "private, no-store",
          })
          .send(file.body);
      }),
    );

  router.get(
    "/:batchId/eligible-students",
    withTenant(BATCH_VIEW),
    asyncRoute(async (req, res) => {
      const a = await batchUser(req, "batches:add-students");
      const query = parseQuery(batchListQuerySchema, req);
      const batch = await tenantTransaction(a.organizationId, (tx) =>
        tx.batch.findFirst({
          where: {
            id: String(req.params.batchId),
            organizationId: a.organizationId,
          },
          select: { collegeId: true, departureDate: true },
        }),
      );
      if (!batch)
        throw new ApiError(
          404,
          "NOT_FOUND",
          "Batch not found. It may have been deleted.",
        );
      if (!batch.collegeId)
        throw new ApiError(
          409,
          "BATCH_COLLEGE_MISSING",
          "This batch has no college yet. Edit the batch and choose its college first.",
        );
      const { rows, total } = await listEligibleStudents(
        a.organizationId,
        { collegeId: batch.collegeId, departureDate: batch.departureDate },
        query,
        { limit: query.pageSize, offset: (query.page - 1) * query.pageSize },
      );
      sendResponse(
        res,
        200,
        "Eligible students retrieved.",
        rows,
        pageMeta(total, query),
      );
    }),
  );

  router.post(
    "/:batchId/students",
    withTenant(BATCH_VIEW),
    asyncRoute(async (req, res) => {
      const a = await batchUser(req, ["batches:add-students", "batches:apply"]);
      const result = await addStudents(
        a,
        String(req.params.batchId),
        parseStudentIds(req),
      );
      sendResponse(
        res,
        200,
        result.count === 1
          ? "Student added to the batch."
          : `${result.count} students added to the batch.`,
        result,
      );
    }),
  );

  router.post(
    "/:batchId/students/:studentId/luggage",
    withTenant(BATCH_VIEW),
    asyncRoute(async (req, res) => {
      const a = await batchUser(req, "batches:add-students");
      sendResponse(
        res,
        200,
        "Luggage added.",
        await addLuggage(
          a,
          String(req.params.batchId),
          String(req.params.studentId),
        ),
      );
    }),
  );

  router.post(
    "/:batchId/students/remove",
    withTenant(BATCH_VIEW),
    asyncRoute(async (req, res) => {
      const a = await batchUser(req, "batches:remove-students");
      const result = await removeStudents(
        a,
        String(req.params.batchId),
        parseStudentIds(req),
      );
      sendResponse(
        res,
        200,
        result.count === 1
          ? "Student removed from the batch."
          : `${result.count} students removed from the batch.`,
        result,
      );
    }),
  );
};

import { Router } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { BATCH_VIEW, batchAdmin, batchUser } from "./access.js";
import { batchListQuerySchema } from "./filters.js";
import {
  batchHistory,
  historyQuerySchema,
  permissionHistory,
} from "./history.js";
import { batchReferenceData } from "./reference-data.js";
import {
  batchCreateSchema,
  batchUpdateSchema,
  createBatch,
  deleteBatch,
  updateBatch,
} from "./service.js";
import { batchSummary, listBatches } from "./student-list.js";
import {
  pageMeta,
  parseQuery,
  registerBatchStudentRoutes,
} from "./student-routes.js";

export { batchAdmin };
export const batchRouter = Router();

const INVALID_BATCH =
  "Enter a Batch No, a name, a college and a batch date. The capacity can be empty or from 1 to 1000.";

batchRouter.get(
  "/",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchUser(req);
    const query = parseQuery(batchListQuerySchema, req);
    const { rows, total } = await listBatches(a.organizationId, query, {
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    sendResponse(res, 200, "Batches retrieved.", rows, pageMeta(total, query));
  }),
);

batchRouter.get(
  "/summary",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchUser(req);
    sendResponse(
      res,
      200,
      "Batch summary retrieved.",
      await batchSummary(a.organizationId),
    );
  }),
);

batchRouter.get(
  "/reference-data",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchUser(req);
    sendResponse(
      res,
      200,
      "Batch options retrieved.",
      await batchReferenceData(a.organizationId, a.isAdmin),
    );
  }),
);

batchRouter.get(
  "/permission-history",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchAdmin(req);
    const query = parseQuery(historyQuerySchema, req);
    const { rows, total } = await permissionHistory(a.organizationId, query);
    sendResponse(
      res,
      200,
      "Permission history retrieved.",
      rows,
      pageMeta(total, query),
    );
  }),
);

registerBatchStudentRoutes(batchRouter);

batchRouter.get(
  "/:batchId/history",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchUser(req);
    const query = parseQuery(historyQuerySchema, req);
    const { rows, total } = await batchHistory(
      a.organizationId,
      String(req.params.batchId),
      query,
    );
    sendResponse(
      res,
      200,
      "Batch history retrieved.",
      rows,
      pageMeta(total, query),
    );
  }),
);

batchRouter.post(
  "/",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchUser(req, "batches:create");
    const parsed = batchCreateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", INVALID_BATCH);
    sendResponse(res, 201, "Batch created.", await createBatch(a, parsed.data));
  }),
);

batchRouter.put(
  "/:batchId",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchUser(req, "batches:edit");
    const parsed = batchUpdateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", INVALID_BATCH);
    sendResponse(
      res,
      200,
      "Batch updated.",
      await updateBatch(a, String(req.params.batchId), parsed.data),
    );
  }),
);

batchRouter.delete(
  "/:batchId",
  withTenant(BATCH_VIEW),
  asyncRoute(async (req, res) => {
    const a = await batchUser(req, "batches:delete");
    sendResponse(
      res,
      200,
      "Batch deleted.",
      await deleteBatch(a, String(req.params.batchId)),
    );
  }),
);

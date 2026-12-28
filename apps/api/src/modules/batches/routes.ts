import { Router, type Request } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { account, asyncRoute } from "../admissions/route-support.js";
import { batchCreateSchema, createBatch, listBatches } from "./service.js";

export const batchRouter = Router();

/** Admission accounts also hold the batch permissions, so batches need this role check as well. */
export const batchAdmin = async (req: Request) => {
  const a = await account(req);
  if (!a.isAdmin)
    throw new ApiError(403, "FORBIDDEN", "Only an Organization Admin can manage batches.");
  return a;
};

batchRouter.get(
  "/",
  withTenant("batches:read"),
  asyncRoute(async (req, res) => {
    const a = await batchAdmin(req);
    sendResponse(res, 200, "Batches retrieved.", await listBatches(a.organizationId));
  }),
);

batchRouter.post(
  "/",
  withTenant("batches:manage"),
  asyncRoute(async (req, res) => {
    const a = await batchAdmin(req);
    const parsed = batchCreateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Enter a name, destination, departure date and a capacity from 1 to 1000.");
    sendResponse(res, 201, "Batch created.", await createBatch(a.organizationId, a.userId, parsed.data));
  }),
);

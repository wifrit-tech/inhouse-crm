import { Router, type Request } from "express";
import type { z } from "zod";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { account, asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { exportTranslations } from "./export.js";
import { translationExportQuerySchema, translationListQuerySchema } from "./filters.js";
import { listTranslations, translationSummary } from "./list.js";
import {
  applySchema, applyTranslation, receiveSchema, receiveTranslation, translationDetail, translationReferenceData, undoSchema, undoTranslation,
} from "./service.js";

export const translationRouter = Router();

const guard = withTenant("applications:manage");

/** INTERNAL workspaces only. The module belongs to the Organization Admin, whatever permissions others hold. */
const translationAdmin = async (req: Request) => {
  const a = await account(req);
  if (!a.isAdmin) throw new ApiError(403, "FORBIDDEN", "Only an Organization Admin can manage document translation.");
  return a;
};
const parseBody = <T extends z.ZodType>(schema: T, req: Request, message: string): z.infer<T> => {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", message);
  return parsed.data;
};
const students = (count: number) => `${count} ${count === 1 ? "student" : "students"}`;

translationRouter.get("/", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  const query = parseQuery(translationListQuerySchema, req);
  const { rows, total } = await listTranslations(a.organizationId, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
  sendResponse(res, 200, "Translation list retrieved.", rows, pageMeta(total, query));
}));

translationRouter.get("/summary", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  sendResponse(res, 200, "Translation summary retrieved.", await translationSummary(a.organizationId));
}));

translationRouter.get("/reference-data", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  sendResponse(res, 200, "Translation options retrieved.", await translationReferenceData(a.organizationId));
}));

translationRouter.get("/export", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  const { format, columns, ...filters } = parseQuery(translationExportQuerySchema, req);
  const file = await exportTranslations(a.organizationId, filters, format, columns);
  res
    .set({ "Content-Type": file.contentType, "Content-Disposition": `attachment; filename="${file.fileName}"`, "Cache-Control": "private, no-store" })
    .send(file.body);
}));

translationRouter.post("/apply", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  const input = parseBody(applySchema, req, "Select between 1 and 100 students and choose a translator.");
  const result = await applyTranslation(a, input);
  sendResponse(res, 200, `${students(result.count)} sent to the translator.`, result);
}));

translationRouter.post("/receive", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  const result = await receiveTranslation(a, parseBody(receiveSchema, req, "Select between 1 and 100 students."));
  sendResponse(res, 200, `Translation received for ${students(result.count)}.`, result);
}));

translationRouter.get("/:applicationId", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  sendResponse(res, 200, "Translation details retrieved.", await translationDetail(a.organizationId, String(req.params.applicationId)));
}));

translationRouter.post("/:applicationId/undo", guard, asyncRoute(async (req, res) => {
  const a = await translationAdmin(req);
  const input = parseBody(undoSchema, req, "Refresh the list and try again.");
  sendResponse(res, 200, "The last step was undone.", await undoTranslation(a, String(req.params.applicationId), input));
}));

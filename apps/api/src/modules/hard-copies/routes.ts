import { Router } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { HARD_COPY_EXPORT, HARD_COPY_MANAGE, HARD_COPY_VIEW, hardCopyUser } from "./access.js";
import { exportQuery, listQuery, summaryQuery } from "./filters.js";
import { receiveHardCopies, receiveSchema, removeHardCopy, removeSchema } from "./receive.js";
import { exportHardCopies, hardCopySummary } from "./report.js";
import { getHardCopyStudent } from "./student-detail.js";
import { hardCopyReferenceData, hardCopyStats, listHardCopies } from "./student-list.js";

/**
 * Hard Copy: the paper documents the office received. Every route also needs leads:read, which `hardCopyUser` checks.
 * A new route also goes into admission-role-boundary.ts.
 */
export const hardCopyRouter = Router();

hardCopyRouter.get(
  "/",
  withTenant(HARD_COPY_VIEW),
  asyncRoute(async (req, res) => {
    const user = await hardCopyUser(req);
    const query = parseQuery(listQuery, req);
    const { rows, total } = await listHardCopies(user, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
    sendResponse(res, 200, "Students retrieved.", rows, pageMeta(total, query));
  }),
);

hardCopyRouter.get(
  "/stats",
  withTenant(HARD_COPY_VIEW),
  asyncRoute(async (req, res) => {
    sendResponse(res, 200, "Numbers retrieved.", await hardCopyStats(await hardCopyUser(req)));
  }),
);

hardCopyRouter.get(
  "/summary",
  withTenant(HARD_COPY_VIEW),
  asyncRoute(async (req, res) => {
    const user = await hardCopyUser(req);
    sendResponse(res, 200, "Report retrieved.", await hardCopySummary(user, parseQuery(summaryQuery, req)));
  }),
);

hardCopyRouter.get(
  "/reference-data",
  withTenant(HARD_COPY_VIEW),
  asyncRoute(async (req, res) => {
    const user = await hardCopyUser(req);
    sendResponse(res, 200, "Filter options retrieved.", await hardCopyReferenceData(user));
  }),
);

hardCopyRouter.get(
  "/export",
  withTenant(HARD_COPY_EXPORT),
  asyncRoute(async (req, res) => {
    const user = await hardCopyUser(req, HARD_COPY_EXPORT);
    const { format, columns, ...filters } = parseQuery(exportQuery, req);
    const file = await exportHardCopies(user, filters, format, columns);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
    res.send(file.body);
  }),
);

hardCopyRouter.get(
  "/students/:studentId",
  withTenant(HARD_COPY_VIEW),
  asyncRoute(async (req, res) => {
    const user = await hardCopyUser(req);
    sendResponse(res, 200, "Hard copies retrieved.", await getHardCopyStudent(user, String(req.params.studentId)));
  }),
);

hardCopyRouter.post(
  "/students/:studentId/receive",
  withTenant(HARD_COPY_MANAGE),
  asyncRoute(async (req, res) => {
    const user = await hardCopyUser(req, HARD_COPY_MANAGE);
    const parsed = receiveSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose a real date, a rack and the documents you received.");
    sendResponse(res, 200, "Hard copies saved.", await receiveHardCopies(user, String(req.params.studentId), parsed.data));
  }),
);

hardCopyRouter.post(
  "/students/:studentId/remove",
  withTenant(HARD_COPY_MANAGE),
  asyncRoute(async (req, res) => {
    const user = await hardCopyUser(req, HARD_COPY_MANAGE);
    const parsed = removeSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Write why the mark is removed, in up to 500 characters. To return a document to the student, use Document Handover.");
    sendResponse(res, 200, "Mark removed.", await removeHardCopy(user, String(req.params.studentId), parsed.data));
  }),
);

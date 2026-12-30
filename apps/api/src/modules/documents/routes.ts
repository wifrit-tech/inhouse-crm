import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { sendStudentDocumentPreview } from "../student/cloudinary-storage.js";
import { DOCUMENT_VIEW, documentUser } from "./access.js";
import { exportDocumentStudents } from "./export.js";
import { documentExportQuery, documentListQuery, documentReportQuery, stepReportQuery } from "./filters.js";
import { documentReport, stepReport } from "./reports.js";
import { documentReviewSchema, findDocumentFile, getDocumentStudent, reviewDocument } from "./student-detail.js";
import { documentReferenceData, listDocumentStudents } from "./student-list.js";

/** Documents: checking the soft copies that students upload. A new route also goes into admission-role-boundary.ts. */
export const documentRouter = Router();

documentRouter.get(
  "/reference-data",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req);
    sendResponse(res, 200, "Filter options retrieved.", await documentReferenceData(user));
  }),
);

documentRouter.get(
  "/students",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req);
    const query = parseQuery(documentListQuery, req);
    const { rows, total } = await listDocumentStudents(user, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
    sendResponse(res, 200, "Students retrieved.", rows, pageMeta(total, query));
  }),
);

documentRouter.get(
  "/export/students",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req, "documents:export");
    const { format, columns, ...filters } = parseQuery(documentExportQuery, req);
    const file = await exportDocumentStudents(user, filters, format, columns);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
    res.send(file.body);
  }),
);

documentRouter.get(
  "/reports/steps",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req);
    sendResponse(res, 200, "Report retrieved.", await stepReport(user, parseQuery(stepReportQuery, req)));
  }),
);

documentRouter.get(
  "/reports/documents",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req);
    sendResponse(res, 200, "Report retrieved.", await documentReport(user, parseQuery(documentReportQuery, req)));
  }),
);

documentRouter.get(
  "/students/:studentId",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req);
    sendResponse(res, 200, "Student documents retrieved.", await getDocumentStudent(user, String(req.params.studentId)));
  }),
);

const fileQuery = z.object({ download: z.literal("1").optional() }).strict();
documentRouter.get(
  "/students/:studentId/files/:documentId",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req);
    const { download } = parseQuery(fileQuery, req);
    const file = await findDocumentFile(user, String(req.params.studentId), String(req.params.documentId));
    await sendStudentDocumentPreview(res, file, download === "1");
  }),
);

documentRouter.patch(
  "/students/:studentId/files/:documentId/review",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentUser(req, "documents:manage");
    const parsed = documentReviewSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Choose Verify or Reject. A rejection needs a reason, and remarks can have up to 1000 characters.");
    const result = await reviewDocument(user, String(req.params.studentId), String(req.params.documentId), parsed.data);
    sendResponse(res, 200, "Document review saved.", result);
  }),
);

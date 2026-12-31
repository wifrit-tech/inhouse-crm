import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { VERIFICATION_LEVELS } from "@crm/shared";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { sendStudentDocumentPreview } from "../student/cloudinary-storage.js";
import { DOCUMENT_ANY, DOCUMENT_VIEW, documentStaff, VERIFY } from "./access.js";
import { exportDocumentStudents, exportLevel, exportTypes } from "./export.js";
import { LEVEL_QUERIES, studentExportQuery, studentListQuery, typeReportQuery } from "./filters.js";
import { listLevelStudents } from "./level-students.js";
import { typeReport } from "./reports.js";
import { canPreview, findDocumentFile, getDocumentStudent } from "./student-detail.js";
import { documentReferenceData, listDocumentStudents } from "./student-list.js";
import { decideDocument, decisionSchema, getLevelStudent } from "./verification.js";

/** Documents: checking what students upload, in two levels. A new route also goes into admission-role-boundary.ts. */
export const documentRouter = Router();
const EXPORT = "documents:export";

const sendFile = (res: Response, file: Awaited<ReturnType<typeof exportTypes>>) => {
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
  res.send(file.body);
};

documentRouter.get(
  "/reference-data",
  withTenant(DOCUMENT_ANY),
  asyncRoute(async (req, res) => {
    const user = await documentStaff(req, DOCUMENT_ANY);
    sendResponse(res, 200, "Filter options retrieved.", await documentReferenceData(user));
  }),
);

for (const level of VERIFICATION_LEVELS) {
  const sendList = (permission: string) =>
    asyncRoute(async (req: Request, res: Response) => {
      const user = await documentStaff(req, [permission]);
      const query = parseQuery(LEVEL_QUERIES[level].list, req);
      const { rows, total, counts } = await listLevelStudents(user, level, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
      sendResponse(res, 200, "Students retrieved.", rows, { ...pageMeta(total, query), counts });
    });

  // The list of work needs the permission of the level, and the report the one for reading.
  documentRouter.get(`/verification/${level}`, withTenant(VERIFY[level]), sendList(VERIFY[level]));
  documentRouter.get(
    `/verification/${level}/students/:studentId`,
    withTenant(VERIFY[level]),
    asyncRoute(async (req, res) => {
      const user = await documentStaff(req, [VERIFY[level]]);
      const { documents, ...student } = await getLevelStudent(user, level, String(req.params.studentId));
      const files = documents.map(({ mimeType, ...row }) => ({ ...row, canPreview: canPreview(mimeType) }));
      sendResponse(res, 200, "Student documents retrieved.", { ...student, documents: files });
    }),
  );
  documentRouter.get(`/reports/verification/${level}`, withTenant(DOCUMENT_VIEW), sendList(DOCUMENT_VIEW));
  documentRouter.get(
    `/export/verification-${level}`,
    withTenant(DOCUMENT_VIEW),
    asyncRoute(async (req, res) => {
      const user = await documentStaff(req, [DOCUMENT_VIEW], [EXPORT]);
      const { format, columns, ...filters } = parseQuery(LEVEL_QUERIES[level].export, req);
      sendFile(res, await exportLevel(user, level, filters, format, columns));
    }),
  );
  documentRouter.patch(
    `/verification/${level}/:documentId`,
    withTenant(VERIFY[level]),
    asyncRoute(async (req, res) => {
      const user = await documentStaff(req, [VERIFY[level]]);
      const parsed = decisionSchema.safeParse(req.body);
      if (!parsed.success)
        throw new ApiError(400, "VALIDATION_ERROR", "Choose Approve or Reject. A rejection needs a reason, and remarks can have up to 1000 characters.");
      const result = await decideDocument(user, level, String(req.params.documentId), parsed.data);
      sendResponse(res, 200, parsed.data.decision === "APPROVED" ? "Document approved." : "Document rejected.", result);
    }),
  );
}

documentRouter.get(
  "/reports/documents",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentStaff(req, [DOCUMENT_VIEW]);
    sendResponse(res, 200, "Report retrieved.", await typeReport(user, parseQuery(typeReportQuery, req)));
  }),
);

documentRouter.get(
  "/export/documents",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentStaff(req, [DOCUMENT_VIEW], [EXPORT]);
    const { format, columns, ...filters } = parseQuery(studentExportQuery, req);
    sendFile(res, await exportTypes(user, filters, format, columns));
  }),
);

documentRouter.get(
  "/students",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentStaff(req, [DOCUMENT_VIEW]);
    const query = parseQuery(studentListQuery, req);
    const { rows, total } = await listDocumentStudents(user, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
    sendResponse(res, 200, "Students retrieved.", rows, pageMeta(total, query));
  }),
);

documentRouter.get(
  "/export/students",
  withTenant(DOCUMENT_VIEW),
  asyncRoute(async (req, res) => {
    const user = await documentStaff(req, [DOCUMENT_VIEW], [EXPORT]);
    const { format, columns, ...filters } = parseQuery(studentExportQuery, req);
    sendFile(res, await exportDocumentStudents(user, filters, format, columns));
  }),
);

documentRouter.get(
  "/students/:studentId",
  withTenant(DOCUMENT_ANY),
  asyncRoute(async (req, res) => {
    const user = await documentStaff(req, DOCUMENT_ANY);
    sendResponse(res, 200, "Student documents retrieved.", await getDocumentStudent(user, String(req.params.studentId)));
  }),
);

const fileQuery = z.object({ download: z.literal("1").optional() }).strict();
documentRouter.get(
  "/students/:studentId/files/:documentId",
  withTenant(DOCUMENT_ANY),
  asyncRoute(async (req, res) => {
    const user = await documentStaff(req, DOCUMENT_ANY);
    const { download } = parseQuery(fileQuery, req);
    const file = await findDocumentFile(user, String(req.params.studentId), String(req.params.documentId));
    await sendStudentDocumentPreview(res, file, download === "1");
  }),
);

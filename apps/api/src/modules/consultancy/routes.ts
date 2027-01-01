import { Router, type Response } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { hiddenExportColumns, layoutMeta } from "../layouts/view.js";
import { consultancyUser } from "./access.js";
import { cancelledSummary, listCancelledStudents } from "./cancelled-list.js";
import { exportCancelledStudents, exportConsultancyStudents, exportReceivables } from "./export.js";
import { addRemark, getStudentFee, listRemarks, remarkSchema, setTotalFee, totalFeeSchema } from "./fees.js";
import { cancelledQueries, receivableQueries, studentQueries } from "./filters.js";
import { addPaymentRoutes } from "./payment-routes.js";
import { addReceiptRoutes } from "./receipt-routes.js";
import { addRefundRoutes } from "./refund-routes.js";
import { listReceivables, receivableSummary } from "./receivable-list.js";
import { consultancyReferenceData, consultancyStudentSummary, listConsultancyStudents } from "./student-list.js";

export const consultancyRouter = Router();
const STUDENTS_PAGE = "consultancy:students", RECEIVABLES_PAGE = "consultancy:receivables", CANCELLED_PAGE = "consultancy:cancelled";
const sendFile = (res: Response, file: { contentType: string; fileName: string; body: Buffer }) => {
  res.setHeader("Content-Type", file.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
  res.send(file.body);
};

consultancyRouter.get(
  "/students",
  withTenant(STUDENTS_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    const query = parseQuery(studentQueries.list, req);
    const { rows, total } = await listConsultancyStudents(user, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
    sendResponse(res, 200, "Students retrieved.", rows, { ...pageMeta(total, query), ...(await layoutMeta(req, "student-consultancy")) });
  }),
);

consultancyRouter.get(
  "/students/summary",
  withTenant(STUDENTS_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    sendResponse(res, 200, "Totals retrieved.", await consultancyStudentSummary(user, parseQuery(studentQueries.summary, req)));
  }),
);

consultancyRouter.get(
  "/reference-data",
  withTenant([STUDENTS_PAGE, RECEIVABLES_PAGE, CANCELLED_PAGE]),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    sendResponse(res, 200, "Filter options retrieved.", await consultancyReferenceData(user));
  }),
);

consultancyRouter.get(
  "/export/students",
  withTenant(STUDENTS_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req, "consultancy:export");
    const { format, columns, ...filters } = parseQuery(studentQueries.export, req);
    sendFile(res, await exportConsultancyStudents(user, filters, format, columns, await hiddenExportColumns(req, "student-consultancy")));
  }),
);

consultancyRouter.get(
  "/receivables",
  withTenant(RECEIVABLES_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    const query = parseQuery(receivableQueries.list, req);
    const { rows, total } = await listReceivables(user, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
    sendResponse(res, 200, "Fees receivable retrieved.", rows, { ...pageMeta(total, query), ...(await layoutMeta(req, "fees-receivable")) });
  }),
);

consultancyRouter.get(
  "/receivables/summary",
  withTenant(RECEIVABLES_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    sendResponse(res, 200, "Totals retrieved.", await receivableSummary(user, parseQuery(receivableQueries.summary, req)));
  }),
);

consultancyRouter.get(
  "/export/receivables",
  withTenant(RECEIVABLES_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req, "consultancy:export");
    const { format, columns, ...filters } = parseQuery(receivableQueries.export, req);
    sendFile(res, await exportReceivables(user, filters, format, columns, await hiddenExportColumns(req, "fees-receivable")));
  }),
);

consultancyRouter.get(
  "/cancelled",
  withTenant(CANCELLED_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    const query = parseQuery(cancelledQueries.list, req);
    const { rows, total } = await listCancelledStudents(user, query, { limit: query.pageSize, offset: (query.page - 1) * query.pageSize });
    sendResponse(res, 200, "Cancelled students retrieved.", rows, { ...pageMeta(total, query), ...(await layoutMeta(req, "cancelled-students")) });
  }),
);

consultancyRouter.get(
  "/cancelled/summary",
  withTenant(CANCELLED_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    sendResponse(res, 200, "Totals retrieved.", await cancelledSummary(user, parseQuery(cancelledQueries.summary, req)));
  }),
);

consultancyRouter.get(
  "/export/cancelled",
  withTenant(CANCELLED_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req, "consultancy:export");
    const { format, columns, ...filters } = parseQuery(cancelledQueries.export, req);
    sendFile(res, await exportCancelledStudents(user, filters, format, columns, await hiddenExportColumns(req, "cancelled-students")));
  }),
);

consultancyRouter.get(
  "/students/:studentId/fee",
  withTenant(STUDENTS_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req, "consultancy:edit-fee");
    sendResponse(res, 200, "Fee retrieved.", await getStudentFee(user, String(req.params.studentId)));
  }),
);

consultancyRouter.put(
  "/students/:studentId/fee",
  withTenant(STUDENTS_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req, "consultancy:edit-fee");
    const parsed = totalFeeSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Enter a total fee above zero, with at most 8 digits and 2 decimals. The note can have up to 500 characters.");
    sendResponse(res, 200, "Total fee saved.", await setTotalFee(user, String(req.params.studentId), parsed.data));
  }),
);

consultancyRouter.get(
  "/students/:studentId/remarks",
  withTenant(STUDENTS_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req, "consultancy:remarks");
    sendResponse(res, 200, "Remarks retrieved.", await listRemarks(user, String(req.params.studentId)));
  }),
);

consultancyRouter.post(
  "/students/:studentId/remarks",
  withTenant(STUDENTS_PAGE),
  asyncRoute(async (req, res) => {
    const user = await consultancyUser(req, "consultancy:remarks");
    const parsed = remarkSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Write a remark of up to 1000 characters.");
    sendResponse(res, 201, "Remark added.", await addRemark(user, String(req.params.studentId), parsed.data.remark));
  }),
);

addPaymentRoutes(consultancyRouter);
addReceiptRoutes(consultancyRouter);
addRefundRoutes(consultancyRouter);

import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import { unlink } from "node:fs/promises";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { parseSingleFile, resolveStudentFile, storeStudentFile, sendStudentPreview } from "../student/upload.js";
import { detectStudentDocumentType } from "../student/upload.js";
import { sendStudentDocumentPreview } from "../student/cloudinary-storage.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import {
  admissionOverview,
  admissionProfile,
  assignApplication,
  getAdmissionApplication,
  hasAdmissionCollegeAccess,
  listAdmissionApplications,
  listAdmissionColleges,
  updateApplicationExam,
  updateApplicationStatus,
  updateApplicationTravelStatus,
  updateStudentTicket,
  unassignApplication,
  withdrawAndReplaceApplication,
} from "./service.js";
import { paymentsRouter } from "../payments/routes.js";

export const admissionRouter = Router();
export const accountPaymentRouter = paymentsRouter;

const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
const auth = (req: Request) => (req as AuthRequest).auth!;
const internalOnly = (req: Request) => {
  if ((req as AuthRequest).workspaceType !== "INTERNAL")
    throw new ApiError(403, "FORBIDDEN", "Admissions are only available in Internal CRM.");
};
const account = async (req: Request, roles: string[]) => {
  internalOnly(req);
  const a = auth(req);
  const user = await tenantPrisma.user.findFirst({ where: { id: a.userId, organizationId: a.organizationId, status: "ACTIVE" }, select: { id: true, role: true, customRole: { select: { active: true } } } });
  if (!user || !roles.includes(user.role)) throw new ApiError(403, "FORBIDDEN", "You cannot access admission records.");
  return { ...a, role: user.role, customRoleActive: Boolean(user.customRole?.active), isAdmin: user.role === "CRM_ORGANIZATION_ADMIN" };
};
const admissionEmployee = async (req: Request) => {
  const a = await account(req, ["ADMISSION", "CRM_ORGANIZATION_ADMIN"]);
  const manageScope = a.isAdmin ? "ALL" : await getUserEffectivePermissionScope(
    tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
    a.organizationId,
    a.userId,
    "applications:manage",
  );
  if (!a.isAdmin && !a.customRoleActive && req.recordScope === "ALL" && manageScope !== "ALL") {
    const repaired = await tenantPrisma.roleGrant.updateMany({
      where: {
        organizationId: a.organizationId,
        role: "ADMISSION",
        permission: { in: ["applications:read", "applications:manage", "colleges:read"] },
        scope: "ALL",
      },
      data: { scope: "SELF" },
    });
    if (repaired.count > 0) req.recordScope = "SELF";
  }
  const canAssign = a.isAdmin || manageScope === "ALL";
  if (!canAssign && req.recordScope !== "SELF") throw new ApiError(403, "FORBIDDEN", "Admission access must be limited to assigned applications.");
  return { ...a, canAssign };
};
const organizationAdmin = async (req: Request) => {
  const a = await admissionEmployee(req);
  if (!a.canAssign) throw new ApiError(403, "FORBIDDEN", "The applications:manage ALL permission is required to assign applications.");
  return a;
};

const listQuery = z.object({
  collegeId: z.string().trim().min(1).optional(),
  preference: z.coerce.number().int().min(1).max(2).optional(),
  status: z.string().trim().max(60).optional(),
  examStatus: z.string().trim().max(60).optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
const statusSchema = z.object({
  status: z.enum(["CREATED", "DOCUMENTS_PENDING", "READY_FOR_SUBMISSION", "APPLIED", "UNDER_COLLEGE_REVIEW", "ADMISSION_LETTER_RECEIVED", "REJECTED", "ON_HOLD"]),
  remarks: z.string().trim().max(2000).optional(),
}).strict();
const examSchema = z.object({
  examTypeId: z.string().trim().min(1).nullable().optional(),
  examAt: z.string().datetime().nullable().optional(),
  examModeId: z.string().trim().min(1).nullable().optional(),
  examStatus: z.enum(["PENDING", "SCHEDULED", "COMPLETED", "PASSED", "FAILED", "RESCHEDULED", "NOT_REQUIRED"]),
  result: z.string().trim().max(500).nullable().optional(),
  remarks: z.string().trim().max(2000).nullable().optional(),
}).strict();
const travelStatusSchema = z.object({ status: z.enum(["PENDING", "APPLIED", "UNDER_PROCESSING", "RECEIVED", "REJECTED", "ON_HOLD"]) }).strict();
const ticketSchema = z.object({ airline: z.string().trim().min(1).max(120), flightNumber: z.string().trim().min(1).max(80), fromAirport: z.string().trim().min(1).max(120), toAirport: z.string().trim().min(1).max(120), departureAt: z.string().datetime(), ticketRef: z.string().trim().min(1).max(120), status: z.enum(["PENDING", "BOOKING_IN_PROGRESS", "BOOKED", "CANCELLED", "RESCHEDULED"]) }).strict();

admissionRouter.get("/me", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const data = await admissionProfile(a.organizationId, a.userId);
  sendResponse(res, 200, "Admission profile retrieved.", data);
}));

admissionRouter.get("/overview", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const data = await admissionOverview({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign });
  sendResponse(res, 200, "Admission overview retrieved.", data);
}));

admissionRouter.get("/colleges", withTenant("colleges:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const data = a.canAssign
    ? await tenantPrisma.college.findMany({ where: { organizationId: a.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, city: true, country: true } })
    : await listAdmissionColleges(a.organizationId, a.userId);
  sendResponse(res, 200, "Assigned colleges retrieved.", data);
}));

admissionRouter.get("/colleges/:collegeId/applications", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  if (!a.canAssign && !(await hasAdmissionCollegeAccess(a.organizationId, a.userId, String(req.params.collegeId))))
    throw new ApiError(403, "FORBIDDEN", "You do not have access to this college.");
  const parsed = listQuery.safeParse({ ...req.query, collegeId: req.params.collegeId });
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Provide valid admission filters.");
  const data = await listAdmissionApplications({ ...parsed.data, organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign });
  sendResponse(res, 200, "College applications retrieved.", data.rows, { page: parsed.data.page, pageSize: parsed.data.pageSize, total: data.total, totalPages: Math.ceil(data.total / parsed.data.pageSize) });
}));

admissionRouter.get("/applications", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Provide valid admission filters.");
  const data = await listAdmissionApplications({ ...parsed.data, statusCode: parsed.data.status, examStatusCode: parsed.data.examStatus, organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign });
  sendResponse(res, 200, "Admission applications retrieved.", data.rows, { page: parsed.data.page, pageSize: parsed.data.pageSize, total: data.total, totalPages: Math.ceil(data.total / parsed.data.pageSize) });
}));

admissionRouter.get("/applications/:applicationId", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const application = await getAdmissionApplication({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign, applicationId: String(req.params.applicationId) });
  if (!application) throw new ApiError(a.isAdmin ? 404 : 403, a.isAdmin ? "NOT_FOUND" : "FORBIDDEN", a.isAdmin ? "Application not found." : "You do not have access to this college application.");
  const { letterFileKey: _privateLetterFileKey, invitationFileKey: _privateInvitationFileKey, visaFileKey: _privateVisaFileKey, ...safeApplication } = application;
  const examOptions = await tenantPrisma.lookupValue.findMany({
    where: {
      organizationId: a.organizationId,
      category: { in: ["college_application.exam_type", "college_application.exam_mode"] },
      isActive: true,
    },
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { label: "asc" }],
    select: { id: true, category: true, label: true },
  });
  const data = {
    ...safeApplication,
    examTypes: examOptions.filter(({ category }) => category === "college_application.exam_type").map(({ id, label }) => ({ id, label })),
    examModes: examOptions.filter(({ category }) => category === "college_application.exam_mode").map(({ id, label }) => ({ id, label })),
    letterUrl: application.letterReceivedAt ? `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/letter/file` : null,
      student: {
        ...application.student,
        ticketFileKey: undefined,
        flightTicketUrl: application.student.ticketFileKey ? `/api/organization/admissions/students/${encodeURIComponent(application.student.id)}/flight-ticket/file` : null,
      documents: application.student.documents.map((document) => ({
        ...document,
        fileUrl: `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/documents/${encodeURIComponent(document.id)}/file`,
      })),
    },
    examUpdatedBy: application.histories.find((history) => history.eventType === "EXAM_UPDATED")?.changedBy ?? null,
    invitationFileUrl: application.invitationFileKey ? `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/invitation/file` : null,
    visaFileUrl: application.visaFileKey ? `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/visa/file` : null,
  };
  sendResponse(res, 200, "Admission application retrieved.", data);
}));

admissionRouter.patch("/applications/:applicationId/status", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid application status.");
  if (parsed.data.status === "REJECTED" && !parsed.data.remarks?.trim()) throw new ApiError(400, "VALIDATION_ERROR", "Provide a reason when rejecting an application.");
  const result = await updateApplicationStatus({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, applicationId: String(req.params.applicationId), statusCode: parsed.data.status, remarks: parsed.data.remarks });
  sendResponse(res, 200, "Application status updated.", result);
}));

admissionRouter.get("/applications/:applicationId/assignees", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await organizationAdmin(req);
  const application = await tenantPrisma.collegeApplication.findFirst({ where: { id: String(req.params.applicationId), organizationId: a.organizationId, withdrawnAt: null }, select: { collegeId: true } });
  if (!application) throw new ApiError(404, "NOT_FOUND", "Application not found.");
  const rows = await tenantPrisma.employeeCollegeAccess.findMany({ where: { organizationId: a.organizationId, collegeId: application.collegeId, employee: { status: "ACTIVE", role: "ADMISSION" } }, orderBy: [{ employee: { name: "asc" } }, { employeeId: "asc" }], select: { employee: { select: { id: true, name: true, email: true } } } });
  sendResponse(res, 200, "Employees with access to this college retrieved.", rows.map(({ employee }) => employee));
}));

admissionRouter.patch("/applications/:applicationId/exam", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const parsed = examSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Provide valid exam or interview details.");
  const result = await updateApplicationExam({
    organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, applicationId: String(req.params.applicationId),
    examTypeId: parsed.data.examTypeId, examAt: parsed.data.examAt ? new Date(String(parsed.data.examAt)) : null,
    examModeId: parsed.data.examModeId, examStatusCode: parsed.data.examStatus, examResult: parsed.data.result, remarks: parsed.data.remarks,
  });
  sendResponse(res, 200, "Exam or interview details updated.", result);
}));

for (const kind of ["invitation", "visa"] as const) {
  admissionRouter.patch(`/applications/:applicationId/${kind}`, withTenant("applications:manage"), asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const parsed = travelStatusSchema.safeParse(req.body);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid status.");
    const result = await updateApplicationTravelStatus({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, applicationId: String(req.params.applicationId), kind, statusCode: parsed.data.status });
    sendResponse(res, 200, `${kind} status updated.`, result);
  }));
  admissionRouter.post(`/applications/:applicationId/${kind}/file`, withTenant("applications:manage"), asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const application = await getAdmissionApplication({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign, applicationId: String(req.params.applicationId) });
    if (!application) throw new ApiError(404, "NOT_FOUND", "Application not found.");
    const upload = await parseSingleFile(req, { studentDocument: true });
    const fileKey = await storeStudentFile({ organizationId: a.organizationId, studentId: application.studentId, folder: "documents", fileName: upload.fileName, file: upload.file });
    try {
      const field = kind === "invitation" ? "invitationFileKey" : "visaFileKey";
      await tenantTransaction(a.organizationId, async (tx) => {
        const current = await tx.collegeApplication.findFirst({ where: { id: application.id, organizationId: a.organizationId }, select: { student: { select: { userId: true, lead: { select: { assignedToId: true } } } }, college: { select: { name: true } } } });
        if (!current) throw new ApiError(404, "NOT_FOUND", "Application not found.");
        await tx.collegeApplication.update({ where: { id: application.id, organizationId: a.organizationId }, data: { [field]: fileKey } });
        await tx.auditLog.create({ data: { organizationId: a.organizationId, actorUserId: a.userId, action: `admission.${kind}_file_uploaded`, recordType: "CollegeApplication", recordId: application.id } });
        const recipients = [current.student.userId, current.student.lead?.assignedToId];
        if (recipients.some(Boolean)) await tx.notification.createMany({ data: [...new Set(recipients.filter((id): id is string => Boolean(id)))].map((userId) => ({ organizationId: a.organizationId, userId, type: `admission.${kind}_file_uploaded`, payload: { applicationId: application.id, collegeName: current.college.name, message: `A ${kind} file was uploaded for your application.` } })) });
      });
    } catch (error) { const path = resolveStudentFile(fileKey); if (path) await unlink(path).catch(() => undefined); throw error; }
    sendResponse(res, 201, `${kind} file uploaded.`, { fileName: upload.fileName });
  }));
  admissionRouter.get(`/applications/:applicationId/${kind}/file`, withTenant("applications:read"), asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const application = await getAdmissionApplication({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign, applicationId: String(req.params.applicationId) });
    const key = application?.[`${kind}FileKey` as "invitationFileKey" | "visaFileKey"];
    if (!key) throw new ApiError(404, "NOT_FOUND", `${kind} file not found.`);
    await sendStudentPreview(res, key);
  }));
}

admissionRouter.patch("/students/:studentId/flight-ticket", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await account(req, ["ADMISSION", "CRM_ORGANIZATION_ADMIN"]);
  const isManager = a.isAdmin;
  const parsed = ticketSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Provide valid flight ticket details.");
  const result = await updateStudentTicket({ organizationId: a.organizationId, userId: a.userId, studentId: String(req.params.studentId), isManager, data: { ...parsed.data, departureAt: new Date(parsed.data.departureAt), statusCode: parsed.data.status } });
  sendResponse(res, 200, "Flight ticket updated.", result);
}));

admissionRouter.post("/students/:studentId/flight-ticket/file", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await account(req, ["ADMISSION", "CRM_ORGANIZATION_ADMIN"]);
  const isManager = a.isAdmin;
  const student = await tenantPrisma.student.findFirst({ where: { id: String(req.params.studentId), organizationId: a.organizationId, cancelledAt: null, payments: { some: { stage: "REGISTRATION", status: "VERIFIED" } }, ...(isManager ? {} : { applications: { some: { organizationId: a.organizationId, withdrawnAt: null, assignedToId: a.userId, college: { employeeAccess: { some: { organizationId: a.organizationId, employeeId: a.userId } } } } } }) }, select: { id: true } });
  if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found.");
  const upload = await parseSingleFile(req, { studentDocument: true });
  const fileKey = await storeStudentFile({ organizationId: a.organizationId, studentId: student.id, folder: "documents", fileName: upload.fileName, file: upload.file });
  try {
    await tenantTransaction(a.organizationId, async (tx) => {
      const current = await tx.student.findFirst({ where: { id: student.id, organizationId: a.organizationId, cancelledAt: null, payments: { some: { stage: "REGISTRATION", status: "VERIFIED" } }, ...(isManager ? {} : { applications: { some: { withdrawnAt: null, assignedToId: a.userId, college: { employeeAccess: { some: { organizationId: a.organizationId, employeeId: a.userId } } } } } }) }, select: { id: true, userId: true, lead: { select: { assignedToId: true } }, applications: { where: { withdrawnAt: null, assignedToId: { not: null } }, select: { assignedToId: true, college: { select: { employeeAccess: { where: { organizationId: a.organizationId }, select: { employeeId: true } } } } } } } });
      if (!current) throw new ApiError(404, "NOT_FOUND", "Student not found.");
      await tx.student.update({ where: { id: student.id, organizationId: a.organizationId }, data: { ticketFileKey: fileKey } });
      await tx.auditLog.create({ data: { organizationId: a.organizationId, actorUserId: a.userId, action: "admission.flight_ticket_file_uploaded", recordType: "Student", recordId: student.id } });
      const staffIds = current.applications.flatMap((app) => app.college.employeeAccess.filter((access) => access.employeeId === app.assignedToId).map((access) => access.employeeId));
      const recipients = [...new Set([current.userId, current.lead?.assignedToId, ...staffIds].filter((id): id is string => Boolean(id)))];
      if (recipients.length) await tx.notification.createMany({ data: recipients.map((userId) => ({ organizationId: a.organizationId, userId, type: "admission.flight_ticket_uploaded", payload: { studentId: student.id, message: "A flight ticket was uploaded." } })) });
    });
  } catch (error) { const path = resolveStudentFile(fileKey); if (path) await unlink(path).catch(() => undefined); throw error; }
  sendResponse(res, 201, "Flight ticket file uploaded.", { fileName: upload.fileName });
}));

admissionRouter.get("/students/:studentId/flight-ticket/file", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await account(req, ["ADMISSION", "CRM_ORGANIZATION_ADMIN"]);
  const isManager = a.isAdmin;
  const student = await tenantPrisma.student.findFirst({ where: { id: String(req.params.studentId), organizationId: a.organizationId, cancelledAt: null, payments: { some: { stage: "REGISTRATION", status: "VERIFIED" } }, ...(isManager ? {} : { applications: { some: { organizationId: a.organizationId, withdrawnAt: null, assignedToId: a.userId, college: { employeeAccess: { some: { organizationId: a.organizationId, employeeId: a.userId } } } } } }) }, select: { ticketFileKey: true } });
  if (!student?.ticketFileKey) throw new ApiError(404, "NOT_FOUND", "Flight ticket file not found.");
  await sendStudentPreview(res, student.ticketFileKey);
}));

admissionRouter.post("/applications/:applicationId/letter", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const application = await getAdmissionApplication({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign, applicationId: String(req.params.applicationId) });
  if (!application) throw new ApiError(a.isAdmin ? 404 : 403, a.isAdmin ? "NOT_FOUND" : "FORBIDDEN", a.isAdmin ? "Application not found." : "You do not have access to this college application.");
  const upload = await parseSingleFile(req, { studentDocument: true });
  const detected = detectStudentDocumentType(upload.file);
  if (detected?.extension !== ".pdf") throw new ApiError(415, "INVALID_FILE_TYPE", "Upload the admission letter as a PDF.");
  const type = await tenantPrisma.lookupValue.findFirst({ where: { organizationId: a.organizationId, category: "student_document_type", code: "ADMISSION_LETTER", isActive: true }, select: { id: true } });
  if (!type) throw new ApiError(500, "CONFIGURATION_ERROR", "Admission letter document type is not configured.");
  const fileKey = await storeStudentFile({ organizationId: a.organizationId, studentId: application.studentId, folder: "documents", fileName: upload.fileName, file: upload.file });
  try {
    const result = await tenantTransaction(a.organizationId, async (tx) => {
      const current = await tx.collegeApplication.findFirst({ where: { id: application.id, organizationId: a.organizationId, withdrawnAt: null }, select: { id: true, studentId: true, collegeId: true, preference: true, assignedToId: true, status: { select: { code: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } }, college: { select: { name: true } } } });
      if (!current) throw new ApiError(404, "NOT_FOUND", "Application not found.");
      const currentRole = await tx.user.findFirst({ where: { id: a.userId, organizationId: a.organizationId }, select: { role: true } });
      if (currentRole?.role === "ADMISSION") {
        const access = await tx.employeeCollegeAccess.findUnique({ where: { organizationId_employeeId_collegeId: { organizationId: a.organizationId, employeeId: a.userId, collegeId: current.collegeId } }, select: { employeeId: true } });
        if (current.assignedToId !== a.userId || !access) throw new ApiError(404, "NOT_FOUND", "Application not found.");
      }
      const previous = await tx.studentDocument.findFirst({ where: { organizationId: a.organizationId, studentId: current.studentId, docTypeId: type.id, kind: "UPLOAD" }, orderBy: { version: "desc" }, select: { version: true } });
      const document = await tx.studentDocument.create({ data: { organizationId: a.organizationId, studentId: current.studentId, docTypeId: type.id, kind: "UPLOAD", version: (previous?.version ?? 0) + 1, fileKey, fileName: upload.fileName, mimeType: detected.mimeType, uploadedById: a.userId }, select: { id: true, fileName: true } });
      const status = await tx.lookupValue.findFirst({ where: { organizationId: a.organizationId, category: "college_application.status", code: "ADMISSION_LETTER_RECEIVED", isActive: true }, select: { id: true, label: true } });
      if (!status) throw new ApiError(500, "CONFIGURATION_ERROR", "Application statuses are not configured.");
      await tx.collegeApplication.update({ where: { id: current.id, organizationId: a.organizationId }, data: { letterFileKey: fileKey, letterReceivedAt: new Date(), statusId: status.id } });
      await tx.collegeApplicationHistory.create({ data: { organizationId: a.organizationId, applicationId: current.id, changedById: a.userId, eventType: "ADMISSION_LETTER_RECEIVED", previousValue: current.status?.code ?? null, newValue: "ADMISSION_LETTER_RECEIVED", studentMessage: `Your admission letter from ${current.college.name} has been received.` } });
      await tx.auditLog.create({ data: { organizationId: a.organizationId, actorUserId: a.userId, action: "admission.letter_received", recordType: "CollegeApplication", recordId: current.id } });
      const recipients = [current.student.userId, current.student.lead?.assignedToId].filter((id): id is string => Boolean(id));
      if (recipients.length) await tx.notification.createMany({ data: [...new Set(recipients)].map((userId) => ({ organizationId: a.organizationId, userId, type: "admission.letter_received", payload: { applicationId: current.id, collegeName: current.college.name, message: `An admission letter from ${current.college.name} has been received.` } })) });
      return { ...document, letterReceivedAt: new Date() };
    });
    sendResponse(res, 201, "Admission letter uploaded.", result);
  } catch (error) {
    const path = resolveStudentFile(fileKey);
    if (path) await unlink(path).catch(() => undefined);
    throw error;
  }
}));

admissionRouter.post("/applications/:applicationId/assignment", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await organizationAdmin(req);
  const parsed = z.object({ assigneeId: z.string().trim().min(1).max(128) }).strict().safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose an Admission employee.");
  const result = await assignApplication({ organizationId: a.organizationId, actorUserId: a.userId, applicationId: String(req.params.applicationId), assigneeId: parsed.data.assigneeId });
  sendResponse(res, 200, "Application assigned.", result);
}));

admissionRouter.delete("/applications/:applicationId/assignment", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await organizationAdmin(req);
  const result = await unassignApplication({ organizationId: a.organizationId, actorUserId: a.userId, applicationId: String(req.params.applicationId) });
  sendResponse(res, 200, "Application unassigned.", result);
}));

admissionRouter.get("/applications/:applicationId/letter/file", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const application = await getAdmissionApplication({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign, applicationId: String(req.params.applicationId) });
  if (!application) throw new ApiError(a.isAdmin ? 404 : 403, a.isAdmin ? "NOT_FOUND" : "FORBIDDEN", a.isAdmin ? "Admission letter not found." : "You do not have access to this college application.");
  if (!application.letterReceivedAt) throw new ApiError(404, "NOT_FOUND", "Admission letter not found.");
  const document = await tenantPrisma.studentDocument.findFirst({
    where: { organizationId: a.organizationId, studentId: application.studentId, fileKey: application.letterFileKey },
    orderBy: { createdAt: "desc" },
    select: { storageProvider: true, fileKey: true, cloudinaryPublicId: true, cloudinaryResourceType: true, cloudinaryFormat: true },
  });
  if (!document) throw new ApiError(404, "NOT_FOUND", "Admission letter not found.");
  await sendStudentDocumentPreview(res, document);
}));

admissionRouter.get("/applications/:applicationId/documents/:documentId/file", withTenant("applications:read"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const application = await getAdmissionApplication({ organizationId: a.organizationId, userId: a.userId, isAdmin: a.isAdmin, canAssign: a.canAssign, applicationId: String(req.params.applicationId) });
  if (!application) throw new ApiError(a.isAdmin ? 404 : 403, a.isAdmin ? "NOT_FOUND" : "FORBIDDEN", a.isAdmin ? "Application not found." : "You do not have access to this college application.");
  const document = await tenantPrisma.studentDocument.findFirst({ where: { id: String(req.params.documentId), organizationId: a.organizationId, studentId: application.studentId }, select: { storageProvider: true, fileKey: true, cloudinaryPublicId: true, cloudinaryResourceType: true, cloudinaryFormat: true } });
  if (!document) throw new ApiError(404, "NOT_FOUND", "Document not found.");
  await sendStudentDocumentPreview(res, document);
}));

admissionRouter.patch("/applications/:applicationId/documents/:documentId/review", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await admissionEmployee(req);
  const parsed = z.object({ status: z.enum(["UNDER_REVIEW", "APPROVED", "REJECTED", "RE_UPLOAD_REQUIRED"]), reason: z.string().trim().max(2000).optional() }).strict().safeParse(req.body);
  if (!parsed.success)
    throw new ApiError(400, "VALIDATION_ERROR", "Choose a document status and provide a reason when rejecting or requesting re-upload.");
  if (["REJECTED", "RE_UPLOAD_REQUIRED"].includes(parsed.data.status) && !parsed.data.reason?.trim())
    throw new ApiError(400, "VALIDATION_ERROR", "Choose a document status and provide a reason when rejecting or requesting re-upload.");
  const application = await tenantPrisma.collegeApplication.findFirst({ where: { id: String(req.params.applicationId), organizationId: a.organizationId, withdrawnAt: null }, select: { id: true, studentId: true } });
  if (!application) throw new ApiError(404, "NOT_FOUND", "Application not found.");
  const result = await tenantTransaction(a.organizationId, async (tx) => {
    if (!a.canAssign) {
      const assigned = await tx.collegeApplication.findFirst({ where: { organizationId: a.organizationId, studentId: application.studentId, withdrawnAt: null, assignedToId: a.userId, college: { employeeAccess: { some: { organizationId: a.organizationId, employeeId: a.userId } } } }, select: { id: true } });
      if (!assigned) throw new ApiError(403, "FORBIDDEN", "You must be assigned to this student and have access to one of their colleges to review shared documents.");
    }
    const document = await tx.studentDocument.findFirst({ where: { id: String(req.params.documentId), organizationId: a.organizationId, studentId: application.studentId }, select: { id: true, status: { select: { code: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } } } });
    if (!document) throw new ApiError(404, "NOT_FOUND", "Document not found.");
    const status = await tx.lookupValue.findFirst({ where: { organizationId: a.organizationId, category: "student_document_status", code: parsed.data.status, isActive: true }, select: { id: true, code: true, label: true } });
    if (!status) throw new ApiError(409, "CONFIGURATION_ERROR", `Document status ${parsed.data.status} is not configured for this organization.`);
    await tx.studentDocument.update({ where: { id: document.id, organizationId: a.organizationId }, data: { statusId: status.id, reviewedById: a.userId, reviewedAt: new Date(), rejectReason: ["REJECTED", "RE_UPLOAD_REQUIRED"].includes(status.code) ? parsed.data.reason!.trim() : null, remarks: parsed.data.reason?.trim() ?? null } });
    await tx.auditLog.create({ data: { organizationId: a.organizationId, actorUserId: a.userId, action: "admission.student_document_reviewed", recordType: "StudentDocument", recordId: document.id, metadata: { from: document.status?.code ?? null, to: status.code, reason: parsed.data.reason?.trim() ?? null, applicationId: application.id } } });
    const recipients = [document.student.userId, document.student.lead?.assignedToId];
    if (recipients.some(Boolean)) await tx.notification.createMany({ data: [...new Set(recipients.filter((id): id is string => Boolean(id)))].map((userId) => ({ organizationId: a.organizationId, userId, type: "admission.student_document_reviewed", payload: { applicationId: application.id, documentId: document.id, status: status.code, reason: parsed.data.reason?.trim() ?? "", message: `A student document was marked ${status.label}.${parsed.data.reason?.trim() ? ` Reason: ${parsed.data.reason.trim()}` : ""}` } })) });
    return { id: document.id, status: { code: status.code, label: status.label }, reason: parsed.data.reason?.trim() ?? null };
  });
  sendResponse(res, 200, "Student document review saved.", result);
}));

admissionRouter.post("/applications/:applicationId/withdraw-and-replace", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await organizationAdmin(req);
  const parsed = z.object({ collegeId: z.string().trim().min(1).max(128) }).strict().safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose a replacement college.");
  const result = await withdrawAndReplaceApplication({ organizationId: a.organizationId, actorUserId: a.userId, applicationId: String(req.params.applicationId), newCollegeId: parsed.data.collegeId });
  sendResponse(res, 201, "Application withdrawn and replaced.", result);
}));

admissionRouter.get("/colleges/:collegeId/access-history", withTenant("colleges:manage"), asyncRoute(async (req, res) => {
  const a = await organizationAdmin(req);
  const rows = await tenantPrisma.employeeCollegeAccessHistory.findMany({ where: { organizationId: a.organizationId, collegeId: String(req.params.collegeId) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, employeeId: true, action: true, createdAt: true, employee: { select: { name: true, email: true } }, changedBy: { select: { name: true } } } });
  sendResponse(res, 200, "College access history retrieved.", rows);
}));

admissionRouter.get("/applications/:applicationId/assignment-history", withTenant("applications:manage"), asyncRoute(async (req, res) => {
  const a = await organizationAdmin(req);
  const rows = await tenantPrisma.collegeApplicationAssignmentHistory.findMany({ where: { organizationId: a.organizationId, applicationId: String(req.params.applicationId) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, createdAt: true, previousAssignee: { select: { id: true, name: true, email: true } }, newAssignee: { select: { id: true, name: true, email: true } }, changedBy: { select: { name: true } } } });
  sendResponse(res, 200, "Application assignment history retrieved.", rows);
}));


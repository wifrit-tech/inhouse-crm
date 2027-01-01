import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../middleware/with-tenant.js";
import { shouldDenyAdmissionRoleApi } from "../../middleware/admission-role-boundary.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { sendStudentDocumentPreview } from "../student/cloudinary-storage.js";
import {
  buildAdmissionApplicationUpdateWhere,
  admissionOverview,
  admissionProfile,
  assignApplication,
  findAdmissionApplicationBySlug,
  getAdmissionApplication,
  getApplicationCustomFields,
  hasAdmissionCollegeAccess,
  admissionLettersForApplication,
  admissionPortalOverview,
  listAdmissionPortalApplications,
  listAssignedAdmissionApplicationsForStudent,
  listAdmissionApplications,
  listAdmissionColleges,
  unassignApplication,
  withdrawAndReplaceApplication,
} from "./service.js";
import { paymentsRouter } from "../payments/routes.js";
import { registerAdmissionApplicationMutationRoutes } from "./application-mutation-routes.js";
import { admissionEmployee, asyncRoute, organizationAdmin } from "./route-support.js";
import { readBuiltInFields } from "../custom-fields/built-in.js";
import { listFormOptions } from "../dropdowns/options.js";
import { withListLayout } from "../layouts/view.js";
import { canViewHivReports, exceptRestricted } from "../documents/access.js";
import { reviewMoved } from "../documents/history.js";

export const admissionRouter = Router();
export const accountPaymentRouter = paymentsRouter;

/** The dropdowns of an application. Everyone who can open one may see their names. */
const APPLICATION_DROPDOWNS = ["application-status", "exam-status", "invitation-status", "visa-status", "flight-ticket-status"] as const;
const formOptions = (organizationId: string) => tenantTransaction(organizationId, (tx) => listFormOptions(tx, organizationId, APPLICATION_DROPDOWNS));
/** For the filters of the lists, and the names shown for an application without a status. */
const listStatuses = async (organizationId: string) => {
  const { "application-status": statuses, "exam-status": examStatuses } = await formOptions(organizationId);
  return { statuses, examStatuses };
};

const listQuery = z
  .object({
    collegeId: z.string().trim().min(1).optional(),
    preference: z.coerce.number().int().min(1).max(2).optional(),
    status: z.string().trim().max(60).optional(),
    examStatus: z.string().trim().max(60).optional(),
    search: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
/** `view` names the page that asks, and `layout` is its preview. Neither changes which applications are listed. */
const applicationListQuery = listQuery.extend({ view: z.literal("exam-interview").optional(), layout: z.literal("draft").optional() });
admissionRouter.get(
  "/me",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const data = await admissionProfile(a.organizationId, a.userId);
    sendResponse(res, 200, "Admission profile retrieved.", data);
  }),
);

admissionRouter.get(
  "/overview",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const data = await admissionOverview({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
    });
    sendResponse(res, 200, "Admission overview retrieved.", data);
  }),
);

admissionRouter.get(
  "/portal/overview",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const data = await admissionPortalOverview({ organizationId: a.organizationId, userId: a.userId, canViewHiv: await canViewHivReports(a.organizationId, a.userId, a.isAdmin) });
    sendResponse(res, 200, "Admission portal overview retrieved.", data);
  }),
);

admissionRouter.get(
  "/portal/applications",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Provide valid admission filters.");
    const data = await listAdmissionPortalApplications({
      organizationId: a.organizationId,
      userId: a.userId,
      canViewHiv: await canViewHivReports(a.organizationId, a.userId, a.isAdmin),
      search: parsed.data.search,
      collegeId: parsed.data.collegeId,
      statusCode: parsed.data.status,
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
    });
    sendResponse(res, 200, "Grouped admission applications retrieved.", data.rows, {
      ...(await listStatuses(a.organizationId)),
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      total: data.total,
      totalPages: Math.ceil(data.total / parsed.data.pageSize),
    });
  }),
);

admissionRouter.get(
  "/portal/students/:studentId",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const assigned = await listAssignedAdmissionApplicationsForStudent(a.organizationId, a.userId, String(req.params.studentId));
    if (!assigned.length) throw new ApiError(404, "NOT_FOUND", "Student application not found.");
    const canViewHiv = await canViewHivReports(a.organizationId, a.userId, a.isAdmin);
    const applications = (await Promise.all(assigned.map(({ id }) => getAdmissionApplication({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: false,
      canAssign: false,
      canUpdateAssignedCollege: false,
      canViewHiv,
      applicationId: id,
    })))).filter((application): application is NonNullable<typeof application> => Boolean(application));
    if (!applications.length) throw new ApiError(404, "NOT_FOUND", "Student application not found.");
    const first = applications[0]!;
    const { staffIssuedIds } = await admissionLettersForApplication(a.organizationId, first);
    const documentAudits = await tenantPrisma.studentDocument.findMany({
      where: { organizationId: a.organizationId, studentId: String(req.params.studentId) },
      select: {
        id: true,
        reviewedAt: true,
        uploadedBy: { select: { id: true, name: true } },
        reviewedBy: { select: { id: true, name: true } },
      },
    });
    const documentAuditById = new Map(documentAudits.map((document) => [document.id, document]));
    const flightTicketUpdate = await tenantPrisma.auditLog.findFirst({
      where: { organizationId: a.organizationId, recordType: "Student", recordId: String(req.params.studentId), action: { in: ["admission.flight_ticket_updated", "admission.flight_ticket_file_uploaded"] } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, actor: { select: { id: true, name: true } } },
    });
    const { ticketFileKey: _privateTicketFileKey, ...safeStudent } = first.student;
    sendResponse(res, 200, "Grouped admission student retrieved.", {
      student: {
        ...safeStudent,
        documents: first.student.documents.filter(({ id }) => !staffIssuedIds.has(id)).map((document) => ({
          ...document,
          reviewedAt: documentAuditById.get(document.id)?.reviewedAt ?? null,
          uploadedBy: documentAuditById.get(document.id)?.uploadedBy ?? null,
          reviewedBy: documentAuditById.get(document.id)?.reviewedBy ?? null,
        })),
        flightTicketUrl: first.student.ticketFileKey
          ? `/api/organization/admissions/students/${encodeURIComponent(String(req.params.studentId))}/flight-ticket/file`
          : null,
      },
      flightTicketLastUpdated: flightTicketUpdate ? { at: flightTicketUpdate.createdAt, by: flightTicketUpdate.actor } : null,
      applications: applications.map((application) => ({
        id: application.id,
        slug: application.slug,
        preference: application.preference,
        college: application.college,
        status: application.status,
        examStatus: application.examStatus,
      })),
    });
  }),
);

admissionRouter.get(
  "/colleges",
  withTenant("colleges:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const data = a.canAssign
      ? await tenantPrisma.college.findMany({
          where: { organizationId: a.organizationId, isActive: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true, city: true, country: true },
        })
      : await listAdmissionColleges(a.organizationId, a.userId);
    sendResponse(res, 200, "Assigned colleges retrieved.", data);
  }),
);

admissionRouter.get(
  "/colleges/:collegeId/applications",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    if (
      !a.canAssign &&
      !(await hasAdmissionCollegeAccess(
        a.organizationId,
        a.userId,
        String(req.params.collegeId),
      ))
    )
      throw new ApiError(
        403,
        "FORBIDDEN",
        "You do not have access to this college.",
      );
    const parsed = listQuery.safeParse({
      ...req.query,
      collegeId: req.params.collegeId,
    });
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid admission filters.",
      );
    const data = await listAdmissionApplications({
      ...parsed.data,
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
    });
    sendResponse(res, 200, "College applications retrieved.", data.rows, {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      total: data.total,
      totalPages: Math.ceil(data.total / parsed.data.pageSize),
    });
  }),
);

admissionRouter.get(
  "/applications",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const parsed = applicationListQuery.safeParse(req.query);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid admission filters.",
      );
    const { view, layout: _layout, ...filters } = parsed.data;
    const data = await listAdmissionApplications({
      ...filters,
      statusCode: filters.status,
      examStatusCode: filters.examStatus,
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
    });
    const { rows, meta } = await withListLayout(req, view ?? "applications", data.rows);
    sendResponse(res, 200, "Admission applications retrieved.", rows, {
      ...(await listStatuses(a.organizationId)),
      page: filters.page,
      pageSize: filters.pageSize,
      total: data.total,
      totalPages: Math.ceil(data.total / filters.pageSize),
      ...meta,
    });
  }),
);

// The web address shows this readable name. Access is checked here and again when the application is opened.
admissionRouter.get(
  "/applications/by-slug/:slug",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const application = await findAdmissionApplicationBySlug({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
      slug: String(req.params.slug),
    });
    if (!application)
      throw new ApiError(404, "NOT_FOUND", "This application is not available. Open it again from the list.");
    sendResponse(res, 200, "Application found.", application);
  }),
);

admissionRouter.get(
  "/applications/:applicationId",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const application = await getAdmissionApplication({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
      canUpdateAssignedCollege: a.canUpdateAssignedCollege,
      canViewHiv: await canViewHivReports(a.organizationId, a.userId, a.isAdmin),
      applicationId: String(req.params.applicationId),
    });
    if (!application)
      throw new ApiError(
        a.isAdmin ? 404 : 403,
        a.isAdmin ? "NOT_FOUND" : "FORBIDDEN",
        a.isAdmin
          ? "Application not found."
          : "You do not have access to this college application.",
      );
    const {
      letterFileKey: _privateLetterFileKey,
      invitationFileKey: _privateInvitationFileKey,
      visaFileKey: _privateVisaFileKey,
      ...safeApplication
    } = application;
    const examOptions = await tenantPrisma.lookupValue.findMany({
      where: {
        organizationId: a.organizationId,
        category: {
          in: [
            "college_application.exam_type",
            "college_application.exam_mode",
          ],
        },
        isActive: true,
      },
      orderBy: [{ category: "asc" }, { sortOrder: "asc" }, { label: "asc" }],
      select: { id: true, category: true, code: true, label: true },
    });
    const letters = a.role === "ADMISSION"
      ? await admissionLettersForApplication(a.organizationId, application)
      : null;
    const documentUrl = (documentId: string) =>
      `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/documents/${encodeURIComponent(documentId)}/file`;
    const customFields = await getApplicationCustomFields(a.organizationId, application.id);
    const data = {
      ...safeApplication,
      ...(customFields.length ? {
        customFields,
        // Admission accounts are limited to an exact list of addresses.
        canEditCustomFields: !shouldDenyAdmissionRoleApi(a.role, "PATCH", `/api/organization/admissions/applications/${application.id}/custom-fields`),
      } : {}),
      ...(letters ? {
        staffLetters: letters.placed.map((letter) => ({ ...letter, fileUrl: documentUrl(letter.id) })),
        hasUnplacedLetter: letters.hasUnplaced,
      } : {}),
      canEditCollege:
        a.isAdmin ||
        (await hasAdmissionCollegeAccess(
          a.organizationId,
          a.userId,
          application.collegeId,
        )),
      dropdowns: await formOptions(a.organizationId),
      ...(await tenantTransaction(a.organizationId, (tx) => readBuiltInFields(tx, a.organizationId, "APPLICATION"))),
      examTypes: examOptions
        .filter(({ category }) => category === "college_application.exam_type")
        .map(({ id, code, label }) => ({ id, code, label })),
      examModes: examOptions
        .filter(({ category }) => category === "college_application.exam_mode")
        .map(({ id, code, label }) => ({ id, code, label })),
      letterUrl: application.letterReceivedAt
        ? `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/letter/file`
        : null,
      student: {
        ...application.student,
        ticketFileKey: undefined,
        flightTicketUrl: application.student.ticketFileKey
          ? `/api/organization/admissions/students/${encodeURIComponent(application.student.id)}/flight-ticket/file`
          : null,
        documents: application.student.documents.filter(({ id }) => !letters?.staffIssuedIds.has(id)).map((document) => ({
          ...document,
          fileUrl: documentUrl(document.id),
        })),
      },
      examUpdatedBy:
        application.histories.find(
          (history) => history.eventType === "EXAM_UPDATED",
        )?.changedBy ?? null,
      invitationFileUrl: application.invitationFileKey
        ? `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/invitation/file`
        : null,
      visaFileUrl: application.visaFileKey
        ? `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/visa/file`
        : null,
    };
    sendResponse(res, 200, "Admission application retrieved.", data);
  }),
);

registerAdmissionApplicationMutationRoutes(admissionRouter);

admissionRouter.post(
  "/applications/:applicationId/assignment",
  withTenant("applications:manage"),
  asyncRoute(async (req, res) => {
    const a = await organizationAdmin(req);
    const parsed = z
      .object({ assigneeId: z.string().trim().min(1).max(128) })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose an Admission employee.",
      );
    const result = await assignApplication({
      organizationId: a.organizationId,
      actorUserId: a.userId,
      applicationId: String(req.params.applicationId),
      assigneeId: parsed.data.assigneeId,
    });
    sendResponse(res, 200, "Application assigned.", result);
  }),
);

admissionRouter.delete(
  "/applications/:applicationId/assignment",
  withTenant("applications:manage"),
  asyncRoute(async (req, res) => {
    const a = await organizationAdmin(req);
    const result = await unassignApplication({
      organizationId: a.organizationId,
      actorUserId: a.userId,
      applicationId: String(req.params.applicationId),
    });
    sendResponse(res, 200, "Application unassigned.", result);
  }),
);

admissionRouter.get(
  "/applications/:applicationId/letter/file",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const application = await getAdmissionApplication({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
      canUpdateAssignedCollege: a.canUpdateAssignedCollege,
      applicationId: String(req.params.applicationId),
    });
    if (!application)
      throw new ApiError(
        a.isAdmin ? 404 : 403,
        a.isAdmin ? "NOT_FOUND" : "FORBIDDEN",
        a.isAdmin
          ? "Admission letter not found."
          : "You do not have access to this college application.",
      );
    if (!application.letterReceivedAt)
      throw new ApiError(404, "NOT_FOUND", "Admission letter not found.");
    const document = await tenantPrisma.studentDocument.findFirst({
      where: {
        organizationId: a.organizationId,
        studentId: application.studentId,
        fileKey: application.letterFileKey,
      },
      orderBy: { createdAt: "desc" },
      select: {
        storageProvider: true,
        fileKey: true,
        cloudinaryPublicId: true,
        cloudinaryResourceType: true,
        cloudinaryFormat: true,
      },
    });
    if (!document)
      throw new ApiError(404, "NOT_FOUND", "Admission letter not found.");
    await sendStudentDocumentPreview(res, document);
  }),
);

admissionRouter.get(
  "/applications/:applicationId/documents/:documentId/file",
  withTenant("applications:read"),
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req);
    const application = await getAdmissionApplication({
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
      applicationId: String(req.params.applicationId),
    });
    if (!application)
      throw new ApiError(
        a.isAdmin ? 404 : 403,
        a.isAdmin ? "NOT_FOUND" : "FORBIDDEN",
        a.isAdmin
          ? "Application not found."
          : "You do not have access to this college application.",
      );
    if (a.role === "ADMISSION") {
      const letters = await admissionLettersForApplication(a.organizationId, application);
      const documentId = String(req.params.documentId);
      if (letters.staffIssuedIds.has(documentId) && !letters.placed.some(({ id }) => id === documentId))
        throw new ApiError(404, "NOT_FOUND", "Document not found.");
    }
    const document = await tenantPrisma.studentDocument.findFirst({
      where: {
        id: String(req.params.documentId),
        organizationId: a.organizationId,
        studentId: application.studentId,
        ...exceptRestricted(await canViewHivReports(a.organizationId, a.userId, a.isAdmin)),
      },
      select: {
        storageProvider: true,
        fileKey: true,
        cloudinaryPublicId: true,
        cloudinaryResourceType: true,
        cloudinaryFormat: true,
      },
    });
    if (!document) throw new ApiError(404, "NOT_FOUND", "Document not found.");
    await sendStudentDocumentPreview(res, document);
  }),
);

admissionRouter.patch(
  "/applications/:applicationId/documents/:documentId/review",
  withTenant(["applications:manage", "students:write"]),
  asyncRoute(async (req) => {
    await admissionEmployee(req, true);
    throw reviewMoved();
  }),
);

admissionRouter.post(
  "/applications/:applicationId/withdraw-and-replace",
  withTenant("applications:manage"),
  asyncRoute(async (req, res) => {
    const a = await organizationAdmin(req);
    const parsed = z
      .object({ collegeId: z.string().trim().min(1).max(128) })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a replacement college.",
      );
    const result = await withdrawAndReplaceApplication({
      organizationId: a.organizationId,
      actorUserId: a.userId,
      applicationId: String(req.params.applicationId),
      newCollegeId: parsed.data.collegeId,
    });
    sendResponse(res, 201, "Application withdrawn and replaced.", result);
  }),
);

admissionRouter.get(
  "/colleges/:collegeId/access-history",
  withTenant("colleges:manage"),
  asyncRoute(async (req, res) => {
    const a = await organizationAdmin(req);
    const rows = await tenantPrisma.employeeCollegeAccessHistory.findMany({
      where: {
        organizationId: a.organizationId,
        collegeId: String(req.params.collegeId),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        employeeId: true,
        action: true,
        createdAt: true,
        employee: { select: { name: true, email: true } },
        changedBy: { select: { name: true } },
      },
    });
    sendResponse(res, 200, "College access history retrieved.", rows);
  }),
);

admissionRouter.get(
  "/applications/:applicationId/assignment-history",
  withTenant("applications:manage"),
  asyncRoute(async (req, res) => {
    const a = await organizationAdmin(req);
    const rows =
      await tenantPrisma.collegeApplicationAssignmentHistory.findMany({
        where: {
          organizationId: a.organizationId,
          applicationId: String(req.params.applicationId),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          createdAt: true,
          previousAssignee: { select: { id: true, name: true, email: true } },
          newAssignee: { select: { id: true, name: true, email: true } },
          changedBy: { select: { name: true } },
        },
      });
    sendResponse(res, 200, "Application assignment history retrieved.", rows);
  }),
);

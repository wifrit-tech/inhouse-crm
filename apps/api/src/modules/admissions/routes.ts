import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../middleware/with-tenant.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { sendStudentDocumentPreview } from "../student/cloudinary-storage.js";
import {
  buildAdmissionApplicationUpdateWhere,
  admissionOverview,
  admissionProfile,
  assignApplication,
  getAdmissionApplication,
  hasAdmissionCollegeAccess,
  listAdmissionApplications,
  listAdmissionColleges,
  unassignApplication,
  withdrawAndReplaceApplication,
} from "./service.js";
import { paymentsRouter } from "../payments/routes.js";
import { registerAdmissionApplicationMutationRoutes } from "./application-mutation-routes.js";
import { admissionEmployee, asyncRoute, organizationAdmin } from "./route-support.js";

export const admissionRouter = Router();
export const accountPaymentRouter = paymentsRouter;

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
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid admission filters.",
      );
    const data = await listAdmissionApplications({
      ...parsed.data,
      statusCode: parsed.data.status,
      examStatusCode: parsed.data.examStatus,
      organizationId: a.organizationId,
      userId: a.userId,
      isAdmin: a.isAdmin,
      canAssign: a.canAssign,
    });
    sendResponse(res, 200, "Admission applications retrieved.", data.rows, {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      total: data.total,
      totalPages: Math.ceil(data.total / parsed.data.pageSize),
    });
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
      select: { id: true, category: true, label: true },
    });
    const data = {
      ...safeApplication,
      canEditCollege:
        a.isAdmin ||
        (await hasAdmissionCollegeAccess(
          a.organizationId,
          a.userId,
          application.collegeId,
        )),
      examTypes: examOptions
        .filter(({ category }) => category === "college_application.exam_type")
        .map(({ id, label }) => ({ id, label })),
      examModes: examOptions
        .filter(({ category }) => category === "college_application.exam_mode")
        .map(({ id, label }) => ({ id, label })),
      letterUrl: application.letterReceivedAt
        ? `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/letter/file`
        : null,
      student: {
        ...application.student,
        ticketFileKey: undefined,
        flightTicketUrl: application.student.ticketFileKey
          ? `/api/organization/admissions/students/${encodeURIComponent(application.student.id)}/flight-ticket/file`
          : null,
        documents: application.student.documents.map((document) => ({
          ...document,
          fileUrl: `/api/organization/admissions/applications/${encodeURIComponent(application.id)}/documents/${encodeURIComponent(document.id)}/file`,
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
    const document = await tenantPrisma.studentDocument.findFirst({
      where: {
        id: String(req.params.documentId),
        organizationId: a.organizationId,
        studentId: application.studentId,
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
  asyncRoute(async (req, res) => {
    const a = await admissionEmployee(req, true);
    const parsed = z
      .object({
        status: z.enum([
          "UNDER_REVIEW",
          "APPROVED",
          "REJECTED",
          "RE_UPLOAD_REQUIRED",
        ]),
        reason: z.string().trim().max(2000).optional(),
      })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a document status and provide a reason when rejecting or requesting re-upload.",
      );
    if (
      ["REJECTED", "RE_UPLOAD_REQUIRED"].includes(parsed.data.status) &&
      !parsed.data.reason?.trim()
    )
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a document status and provide a reason when rejecting or requesting re-upload.",
      );
    const application = await tenantPrisma.collegeApplication.findFirst({
      where: {
        id: String(req.params.applicationId),
        organizationId: a.organizationId,
        withdrawnAt: null,
      },
      select: { id: true, studentId: true },
    });
    if (!application)
      throw new ApiError(404, "NOT_FOUND", "Application not found.");
    const result = await tenantTransaction(a.organizationId, async (tx) => {
      const accessible = await tx.collegeApplication.findFirst({
        where: {
          ...buildAdmissionApplicationUpdateWhere({
            organizationId: a.organizationId,
            userId: a.userId,
            isAdmin: a.isAdmin,
            canAssign: a.canAssign,
            canUpdateAssignedCollege: a.canUpdateAssignedCollege,
          }),
          id: application.id,
        },
        select: { id: true },
      });
      if (!accessible)
        throw new ApiError(
          403,
          "FORBIDDEN",
          "You must be assigned to this application and have access to its college to review documents.",
        );
      const document = await tx.studentDocument.findFirst({
        where: {
          id: String(req.params.documentId),
          organizationId: a.organizationId,
          studentId: application.studentId,
        },
        select: {
          id: true,
          status: { select: { code: true } },
          student: {
            select: { userId: true, lead: { select: { assignedToId: true } } },
          },
        },
      });
      if (!document)
        throw new ApiError(404, "NOT_FOUND", "Document not found.");
      const status = await tx.lookupValue.findFirst({
        where: {
          organizationId: a.organizationId,
          category: "student_document_status",
          code: parsed.data.status,
          isActive: true,
        },
        select: { id: true, code: true, label: true },
      });
      if (!status)
        throw new ApiError(
          409,
          "CONFIGURATION_ERROR",
          `Document status ${parsed.data.status} is not configured for this organization.`,
        );
      await tx.studentDocument.update({
        where: { id: document.id, organizationId: a.organizationId },
        data: {
          statusId: status.id,
          reviewedById: a.userId,
          reviewedAt: new Date(),
          rejectReason: ["REJECTED", "RE_UPLOAD_REQUIRED"].includes(status.code)
            ? parsed.data.reason!.trim()
            : null,
          remarks: parsed.data.reason?.trim() ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: a.organizationId,
          actorUserId: a.userId,
          action: "admission.student_document_reviewed",
          recordType: "StudentDocument",
          recordId: document.id,
          metadata: {
            from: document.status?.code ?? null,
            to: status.code,
            reason: parsed.data.reason?.trim() ?? null,
            applicationId: application.id,
          },
        },
      });
      const recipients = [
        document.student.userId,
        document.student.lead?.assignedToId,
      ];
      if (recipients.some(Boolean))
        await tx.notification.createMany({
          data: [
            ...new Set(recipients.filter((id): id is string => Boolean(id))),
          ].map((userId) => ({
            organizationId: a.organizationId,
            userId,
            type: "admission.student_document_reviewed",
            payload: {
              applicationId: application.id,
              documentId: document.id,
              status: status.code,
              reason: parsed.data.reason?.trim() ?? "",
              message: `A student document was marked ${status.label}.${parsed.data.reason?.trim() ? ` Reason: ${parsed.data.reason.trim()}` : ""}`,
            },
          })),
        });
      return {
        id: document.id,
        status: { code: status.code, label: status.label },
        reason: parsed.data.reason?.trim() ?? null,
      };
    });
    sendResponse(res, 200, "Student document review saved.", result);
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

import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { LEAD_MANAGER_ROLE_CODE } from "../../lib/access/lead-manager-role.js";
import { ApiError } from "../../lib/errors.js";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { leadScopeWhere } from "../leads/service.js";
import { sendResponse } from "../../lib/response.js";
import { addStudentDocumentAsAdmin, studentDocumentTypes } from "./service.js";
import { getParsedStudentDocument, parseSingleFile, parseStudentDocumentUpload } from "./upload.js";
import { removeStoredFile, storeStudentFile } from "./stored-file.js";
import { sendStudentDocumentPreview } from "./cloudinary-storage.js";
import { canStaffViewStudentDocument } from "./student-access.js";
import {
  cancelStudentRegistrationInTransaction,
  restoreStudentRegistrationInTransaction,
} from "./registration-cancellation.js";
import {
  cancelPaymentLink,
  checkPaymentLink,
  paymentLinkSelect,
  toPublicPaymentLink,
} from "../payments/link-service.js";
import { readRegistrationFee, toPublicFee } from "../payments/registration-fee.js";
import { batchAdmin } from "../batches/routes.js";
import { setStudentBatch, studentBatchSchema } from "../batches/service.js";
import {
  internalCollegeCreateSchema,
  createCollege,
} from "../colleges/service.js";

export const studentStaffRouter = Router();
const asyncRoute =
  (fn: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
const auth = (req: Request) => (req as AuthRequest).auth!;
const allowed = async (
  req: Request,
  permission: "students:read" | "students:write",
) => {
  if ((req as AuthRequest).workspaceType !== "INTERNAL")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Student features are only available in Internal CRM.",
    );
  const a = auth(req);
  const user = await tenantPrisma.user.findFirst({
    where: { id: a.userId, organizationId: a.organizationId },
    select: { role: true, customRole: { select: { code: true, active: true } } },
  });
  if (user?.role === "CRM_ORGANIZATION_ADMIN")
    return { ...a, role: user.role as string, leadWhere: {} as Prisma.LeadWhereInput };
  const isCounsellor = user?.role === "COUNSELLOR";
  // Restoring stays with the admin and payment links with the assigned counsellor.
  const isLeadManager =
    !isCounsellor &&
    user?.customRole?.active === true &&
    user.customRole.code === LEAD_MANAGER_ROLE_CODE;
  if (!isCounsellor && !isLeadManager)
    throw new ApiError(403, "FORBIDDEN", "You cannot access student records.");
  const scope = await getUserEffectivePermissionScope(
    tenantPrisma as unknown as PrismaClient,
    a.organizationId,
    a.userId,
    permission,
  );
  if (scope === "NONE")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You do not have permission to do this. Ask your organization admin for access to student records.",
    );
  // The grant opens the module. Counsellors still reach only assigned students,
  // and Lead Managers only students whose leads they can see.
  const leadWhere: Prisma.LeadWhereInput = isCounsellor
    ? { assignedToId: a.userId }
    : await leadScopeWhere(tenantPrisma as unknown as Prisma.TransactionClient, {
        organizationId: a.organizationId,
        userId: a.userId,
        workspaceType: "INTERNAL",
        scope,
      });
  return { ...a, role: isCounsellor ? "COUNSELLOR" : "LEAD_MANAGER", leadWhere };
};
const studentWhere = (
  a: { organizationId: string; leadWhere: Prisma.LeadWhereInput },
  id?: string,
) => ({
  organizationId: a.organizationId,
  ...(id ? { id } : {}),
  ...(Object.keys(a.leadWhere).length ? { lead: a.leadWhere } : {}),
});
const assignedCounsellor = async (req: Request) => {
  const a = await allowed(req, "students:write");
  if (a.role !== "COUNSELLOR")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only the assigned counsellor can manage payment links.",
    );
  return a;
};
const listQuerySchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const countryCreateConflict = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002"
    ? new ApiError(409, "CONFLICT", "This country already exists")
    : null;

studentStaffRouter.get(
  "/",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:read");
    const query = listQuerySchema.safeParse(req.query);
    if (!query.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid search and pagination values.",
      );
    const { search, page, pageSize } = query.data;
    const where = {
      ...studentWhere(a),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: "insensitive" as const } },
              { phone: { contains: search } },
              {
                registrationId: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      tenantPrisma.student.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          fullName: true,
          registrationId: true,
          email: true,
          phone: true,
          createdAt: true,
          cancelledAt: true,
          lead: {
            select: {
              course: true,
              assignedTo: { select: { id: true, name: true } },
            },
          },
        },
      }),
      tenantPrisma.student.count({ where }),
    ]);
    const students = rows.map(({ cancelledAt, ...student }) => ({
      ...student,
      status: cancelledAt ? "Cancelled" : "Active",
    }));
    res
      .status(200)
      .json({
        success: true,
        statusCode: 200,
        message: "Students retrieved successfully.",
        data: students,
        meta: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      });
  }),
);
studentStaffRouter.post(
  "/:studentId/cancel-registration",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:write");
    const body = z
      .object({
        reason: z.string().trim().min(1).max(1000),
        confirmPaid: z.boolean().optional(),
      })
      .strict()
      .safeParse(req.body);
    if (!body.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Enter a reason to cancel this registration.",
      );
    const result = await tenantTransaction(a.organizationId, (tx) =>
      cancelStudentRegistrationInTransaction(
        tx,
        a,
        String(req.params.studentId),
        body.data.reason,
        body.data.confirmPaid,
      ),
    );
    sendResponse(res, 200, "Student registration cancelled.", result);
  }),
);
studentStaffRouter.post(
  "/:studentId/restore-registration",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:write");
    const result = await tenantTransaction(a.organizationId, (tx) =>
      restoreStudentRegistrationInTransaction(
        tx,
        a,
        String(req.params.studentId),
      ),
    );
    sendResponse(res, 200, "Student registration restored.", result);
  }),
);
studentStaffRouter.post(
  "/:studentId/payment-links",
  withTenant(),
  // Kept only to answer older screens. Students now pay from the Payment section of their portal.
  asyncRoute(async (req) => {
    await assignedCounsellor(req);
    throw new ApiError(410, "PAYMENT_LINKS_CLOSED", "Payment links can no longer be created. The student pays from the Payment section of the student portal.");
  }),
);
studentStaffRouter.post(
  "/:studentId/payment-links/:linkId/cancel",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await assignedCounsellor(req);
    const link = await cancelPaymentLink(a, String(req.params.studentId), String(req.params.linkId));
    sendResponse(res, 200, "Payment link updated.", link);
  }),
);
studentStaffRouter.post(
  "/:studentId/payment-links/:linkId/check",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await assignedCounsellor(req);
    const link = await checkPaymentLink(a, String(req.params.studentId), String(req.params.linkId));
    sendResponse(res, 200, "Payment status checked.", link);
  }),
);
studentStaffRouter.get(
  "/countries",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:read");
    if (a.role !== "CRM_ORGANIZATION_ADMIN")
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only an organization admin can manage countries.",
      );
    const countries = await tenantPrisma.country.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        isoCode: true,
        phoneCode: true,
        isActive: true,
      },
    });
    sendResponse(res, 200, "Countries retrieved successfully.", countries);
  }),
);
studentStaffRouter.post(
  "/countries",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:write");
    if (a.role !== "CRM_ORGANIZATION_ADMIN")
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only an organization admin can manage countries.",
      );
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(120),
        isoCode: z
          .string()
          .trim()
          .min(2)
          .max(3)
          .transform((v) => v.toUpperCase()),
        phoneCode: z.string().trim().max(12).optional().nullable(),
      })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide a country name and ISO code.",
      );
    try {
      const country = await tenantPrisma.country.create({ data: parsed.data });
      sendResponse(res, 201, "Country created successfully.", country);
    } catch (error) {
      const conflict = countryCreateConflict(error);
      if (conflict) throw conflict;
      throw error;
    }
  }),
);
studentStaffRouter.get(
  "/colleges",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:read");
    if (a.role !== "CRM_ORGANIZATION_ADMIN")
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only an organization admin can manage colleges.",
      );
    const colleges = await tenantPrisma.college.findMany({
      where: { organizationId: a.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        city: true,
        country: true,
        countryId: true,
      },
    });
    sendResponse(res, 200, "Colleges retrieved successfully.", colleges);
  }),
);
studentStaffRouter.post(
  "/colleges",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:write");
    if (a.role !== "CRM_ORGANIZATION_ADMIN")
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only an organization admin can manage colleges.",
      );
    const parsed = internalCollegeCreateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid college details.",
      );
    const college = await createCollege(a.organizationId, parsed.data, {
      actorUserId: a.userId,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    sendResponse(res, 201, "College created successfully.", college);
  }),
);
studentStaffRouter.get(
  "/:id",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:read");
    const student = await tenantPrisma.student.findFirst({
      where: studentWhere(a, String(req.params.id)),
      select: {
        id: true,
        fullName: true,
        registrationId: true,
        email: true,
        phone: true,
        createdAt: true,
        lead: { select: { course: true } },
        firstName: true,
        middleName: true,
        lastName: true,
        gender: true,
        dob: true,
        address: true,
        district: true,
        pinCode: true,
        hsPassYear: true,
        hsMarks: true,
        neetScore: true,
        branch: { select: { branchName: true } },
        user: { select: { email: true } },
        documents: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            fileName: true,
            version: true,
            createdAt: true,
            rejectReason: true,
            docType: { select: { id: true, code: true, label: true, isRequired: true } },
            status: { select: { code: true, label: true } },
          },
        },
        paymentLinks: { orderBy: { createdAt: "desc" }, take: 1, select: paymentLinkSelect },
        registrationCompletedAt: true,
      },
    });
    if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found.");
    const { paymentLinks: [link], registrationCompletedAt, ...detail } = student;
    const [fee, documentTypes] = await tenantTransaction(a.organizationId, async (tx) => [
      await readRegistrationFee(tx, a.organizationId, student.id),
      // Only the admin uploads documents here. Admission letters have their own button.
      a.role === "CRM_ORGANIZATION_ADMIN"
        ? (await studentDocumentTypes(tx, a.organizationId)).filter(({ code }) => code !== "ADMISSION_LETTER")
        : undefined,
    ] as const);
    sendResponse(res, 200, "Student retrieved successfully.", {
      ...detail,
      paymentLink: link ? toPublicPaymentLink(link) : null,
      registrationPaid: Boolean(registrationCompletedAt),
      registrationFee: toPublicFee(fee),
      ...(documentTypes ? { documentTypes } : {}),
    });
  }),
);
studentStaffRouter.put(
  "/:studentId/batch",
  withTenant("batches:manage"),
  asyncRoute(async (req, res) => {
    const a = await batchAdmin(req);
    const parsed = studentBatchSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Choose a batch, or choose to remove the student from the batch.");
    const result = await setStudentBatch({
      organizationId: a.organizationId,
      actorUserId: a.userId,
      studentId: String(req.params.studentId),
      batchId: parsed.data.batchId,
    });
    sendResponse(res, 200, parsed.data.batchId ? "Batch saved." : "Student removed from the batch.", result);
  }),
);
studentStaffRouter.post(
  "/:studentId/documents",
  withTenant(),
  // Checked before the file is read.
  asyncRoute(async (req, _res, next) => {
    const a = await allowed(req, "students:write");
    if (a.role !== "CRM_ORGANIZATION_ADMIN")
      throw new ApiError(403, "FORBIDDEN", "Only the organization admin can upload documents for a student.");
    next();
  }),
  parseStudentDocumentUpload,
  asyncRoute(async (req, res) => {
    const { organizationId, userId } = auth(req);
    const document = await addStudentDocumentAsAdmin(organizationId, userId, String(req.params.studentId), getParsedStudentDocument(req));
    sendResponse(res, 201, "Document uploaded successfully.", document);
  }),
);
studentStaffRouter.patch(
  "/:studentId/documents/:documentId/review",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:write");
    if (a.role !== "COUNSELLOR" && a.role !== "LEAD_MANAGER")
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only the assigned counsellor or a Lead Manager can review documents.",
      );
    const body = z
      .object({
        decision: z.enum(["VERIFIED", "REJECTED"]),
        reason: z.string().trim().max(1000).optional(),
      })
      .safeParse(req.body);
    if (
      !body.success ||
      (body.data.decision === "REJECTED" && !body.data.reason)
    )
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide a reason when rejecting a document.",
      );
    const result = await tenantTransaction(a.organizationId, async (tx) => {
      const student = await tx.student.findFirst({
        where: studentWhere(a, String(req.params.studentId)),
        select: { id: true },
      });
      if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found.");
      const doc = await tx.studentDocument.findFirst({
        where: {
          id: String(req.params.documentId),
          organizationId: a.organizationId,
          studentId: student.id,
        },
        select: { id: true },
      });
      if (!doc) throw new ApiError(404, "NOT_FOUND", "Document not found.");
      const status = await tx.lookupValue.findFirst({
        where: {
          organizationId: a.organizationId,
          category: "student_document_status",
          code: body.data.decision,
        },
        select: { id: true },
      });
      if (!status)
        throw new ApiError(
          500,
          "CONFIGURATION_ERROR",
          "Document statuses are not configured.",
        );
      return tx.studentDocument.update({
        where: { id: doc.id, organizationId: a.organizationId },
        data: {
          statusId: status.id,
          reviewedById: a.userId,
          reviewedAt: new Date(),
          rejectReason:
            body.data.decision === "REJECTED" ? body.data.reason!.trim() : null,
          remarks:
            body.data.decision === "REJECTED" ? body.data.reason!.trim() : null,
        },
        select: {
          id: true,
          status: { select: { label: true } },
          rejectReason: true,
          reviewedAt: true,
        },
      });
    });
    sendResponse(res, 200, "Document review saved.", result);
  }),
);
studentStaffRouter.get(
  "/:studentId/documents/:documentId/file",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:read");
    const studentId = String(req.params.studentId);
    const file = await tenantPrisma.studentDocument.findFirst({
      where: {
        id: String(req.params.documentId),
        organizationId: a.organizationId,
        studentId,
        student: studentWhere(a),
      },
      select: {
        storageProvider: true,
        fileKey: true,
        cloudinaryPublicId: true,
        cloudinaryResourceType: true,
        cloudinaryFormat: true,
        student: {
          select: {
            id: true,
            organizationId: true,
            lead: { select: { assignedToId: true } },
          },
        },
      },
    });
    if (
      !file ||
      !canStaffViewStudentDocument(
        { ...a, studentId },
        {
          id: file.student.id,
          organizationId: file.student.organizationId,
          assignedCounsellorId: file.student.lead?.assignedToId ?? null,
        },
      )
    )
      throw new ApiError(404, "NOT_FOUND", "File not found.");
    // Word files cannot be previewed, but they can be downloaded.
    await sendStudentDocumentPreview(res, file, req.query.download === "1");
  }),
);
studentStaffRouter.post(
  "/:studentId/admission-letter",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await allowed(req, "students:write");
    const upload = await parseSingleFile(req, { studentDocument: true });
    const findTarget = async (tx: Parameters<Parameters<typeof tenantTransaction>[1]>[0]) => {
      const student = await tx.student.findFirst({
        where: studentWhere(a, String(req.params.studentId)),
        select: { id: true },
      });
      if (!student) throw new ApiError(404, "NOT_FOUND", "Student not found.");
      const type = await tx.lookupValue.findFirst({
        where: {
          organizationId: a.organizationId,
          category: "student_document_type",
          code: "ADMISSION_LETTER",
        },
        select: { id: true },
      });
      if (!type)
        throw new ApiError(
          500,
          "CONFIGURATION_ERROR",
          "Admission letter document type is not configured.",
        );
      return { student, type };
    };
    const { student: owner } = await tenantTransaction(a.organizationId, findTarget);
    const { fileKey, asset } = await storeStudentFile({
      organizationId: a.organizationId,
      studentId: owner.id,
      file: upload.file,
    });
    const result = await tenantTransaction(a.organizationId, async (tx) => {
      // Checked again because the student may have been reassigned during the upload.
      const { student, type } = await findTarget(tx);
      const previous = await tx.studentDocument.findFirst({
        where: {
          organizationId: a.organizationId,
          studentId: student.id,
          docTypeId: type.id,
          kind: "UPLOAD",
        },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      return tx.studentDocument.create({
        data: {
          organizationId: a.organizationId,
          studentId: student.id,
          docTypeId: type.id,
          kind: "UPLOAD",
          version: (previous?.version ?? 0) + 1,
          fileKey,
          ...asset,
          fileName: upload.fileName,
          mimeType: upload.mimeType,
          uploadedById: a.userId,
        },
        select: { id: true, fileName: true },
      });
    }).catch(async (error: unknown) => {
      await removeStoredFile(fileKey);
      throw error;
    });
    sendResponse(res, 201, "Admission letter uploaded.", result);
  }),
);

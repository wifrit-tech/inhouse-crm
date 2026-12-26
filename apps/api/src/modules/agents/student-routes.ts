import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { sendResponse } from "../../lib/response.js";
import {
  agentStudentCreateSchema,
  createAgentStudent,
  getAgentStudent,
  listActiveAdmissionAssignees,
  listAgentStudents,
  requireAgentStudentCreateAccess,
  requireAgentStudentManageAccess,
  requireAgentStudentReadAccess,
  reassignAgentStudent,
  updateAgentStudentStatus,
} from "./student-service.js";
import { parseAgentStudentImportCsv } from "../leads/import-csv.js";
import { parseLeadImportMultipart } from "../leads/import-routes.js";
import {
  attachAgentStudentDuplicateReview,
  createAgentStudentImport,
  getAgentStudentImportBatch,
  listAgentStudentDuplicateReviews,
  listAgentStudentImportBatches,
  rejectAgentStudentDuplicateReview,
} from "./import-service.js";

export const agentStudentRouter = Router();
const asyncRoute =
  (handler: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
const auth = (req: Request) => (req as AuthRequest).auth!;

const listQuerySchema = z
  .object({
    agentId: z.string().trim().min(1).max(128).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
const reassignSchema = z
  .object({
    assigneeId: z.string().trim().min(1).max(128),
    reason: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const statusUpdateSchema = z
  .object({
    statusId: z.string().trim().min(1).max(128),
    remarks: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();
const importOptionsSchema = z
  .object({
    defaultAgentId: z.string().trim().min(1).max(128),
    defaultAssigneeId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
const pageOptionsSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const access = async (req: Request) => {
  const a = auth(req);
  if ((req as AuthRequest).workspaceType !== "INTERNAL")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Agent Student access is only available in Internal CRM.",
    );
  const user = await tenantPrisma.user.findFirst({
    where: { id: a.userId, organizationId: a.organizationId, status: "ACTIVE" },
    select: { role: true },
  });
  if (!user)
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Your session is no longer active.",
    );
  const permissionScope = await getUserEffectivePermissionScope(
    tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
    a.organizationId,
    a.userId,
    "agents:manage",
  );
  return { ...a, role: user.role, permissionScope };
};
export const resolveAgentStudentAccess = access;

agentStudentRouter.post(
  "/",
  withTenant("agents:manage"),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentCreateAccess(a.role, a.permissionScope);
    const parsed = agentStudentCreateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide all required Agent Student details.",
        parsed.error.issues,
      );
    const result = await createAgentStudent({
      organizationId: a.organizationId,
      actorUserId: a.userId,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
      data: parsed.data,
    });
    sendResponse(
      res,
      201,
      "Agent Student added; registration payment is pending verification.",
      result,
    );
  }),
);

const canManageAgents = (a: Awaited<ReturnType<typeof access>>) =>
  a.role === "ADMISSION" &&
  Boolean(a.permissionScope && a.permissionScope !== "NONE");
const requireAdmissionImportRole = (a: Awaited<ReturnType<typeof access>>) => {
  if (a.role !== "ADMISSION")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Organization Admin cannot import or resolve Agent Student duplicates.",
    );
};
const requireOwnOrManagerImportAccess = (
  a: Awaited<ReturnType<typeof access>>,
  uploaderId: string,
) => {
  requireAdmissionImportRole(a);
  if (!canManageAgents(a) && a.userId !== uploaderId)
    throw new ApiError(404, "NOT_FOUND", "Import record not found.");
};
const importReviewUploader = async (organizationId: string, reviewId: string) =>
  tenantPrisma.agentStudentDuplicateReview
    .findFirst({
      where: { id: reviewId, organizationId },
      select: {
        id: true,
        row: { select: { batch: { select: { uploadedById: true } } } },
      },
    })
    .then(
      (review) =>
        review && { id: review.id, uploaderId: review.row.batch.uploadedById },
    );

agentStudentRouter.post(
  "/import",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAdmissionImportRole(a);
    const upload = await parseLeadImportMultipart(req);
    let parsedCsv;
    try {
      parsedCsv = parseAgentStudentImportCsv(
        upload.fileName,
        upload.file,
        upload.actualFieldName,
      );
    } catch (error) {
      if (error && typeof error === "object" && "status" in error)
        throw new ApiError(
          Number(error.status),
          "INVALID_CSV",
          error instanceof Error ? error.message : "CSV could not be parsed.",
        );
      throw error;
    }
    const parsedOptions = importOptionsSchema.safeParse(upload.fields);
    if (!parsedOptions.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a default Agent and valid assignee.",
        parsedOptions.error.issues,
      );
    const defaultAssigneeId = canManageAgents(a)
      ? (parsedOptions.data.defaultAssigneeId ?? a.userId)
      : a.userId;
    if (
      !canManageAgents(a) &&
      parsedOptions.data.defaultAssigneeId &&
      parsedOptions.data.defaultAssigneeId !== a.userId
    )
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Choose yourself as the import assignee.",
      );
    const result = await createAgentStudentImport({
      organizationId: a.organizationId,
      actorUserId: a.userId,
      actorRole: a.role,
      permissionScope: a.permissionScope,
      sourceFileName: upload.fileName.replace(/[\r\n\0]/g, "").slice(-255),
      defaultAgentId: parsedOptions.data.defaultAgentId,
      defaultAssigneeId,
      rows: parsedCsv.rows,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    sendResponse(res, 201, "Agent Student CSV processed.", result.summary);
  }),
);

agentStudentRouter.get(
  "/import/batches",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentReadAccess(a.role, a.permissionScope);
    const parsed = pageOptionsSchema.safeParse(req.query);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid import history filters.",
      );
    const result = await listAgentStudentImportBatches({
      ...a,
      ...parsed.data,
    });
    sendResponse(
      res,
      200,
      "Agent Student import history retrieved.",
      result.batches,
      result.pagination,
    );
  }),
);

agentStudentRouter.get(
  "/import/batches/:batchId",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentReadAccess(a.role, a.permissionScope);
    const batch = await getAgentStudentImportBatch({
      ...a,
      batchId: String(req.params.batchId),
    });
    requireOwnOrManagerImportAccess(a, batch.uploadedById);
    sendResponse(res, 200, "Agent Student import batch retrieved.", batch);
  }),
);

agentStudentRouter.get(
  "/duplicate-review",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentReadAccess(a.role, a.permissionScope);
    const parsed = pageOptionsSchema.safeParse(req.query);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid duplicate review filters.",
      );
    const reviews = await listAgentStudentDuplicateReviews({
      ...a,
      ...parsed.data,
    });
    sendResponse(
      res,
      200,
      "Agent Student duplicate reviews retrieved.",
      reviews,
    );
  }),
);

agentStudentRouter.post(
  "/duplicate-review/:reviewId/attach",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAdmissionImportRole(a);
    const review = await importReviewUploader(
      a.organizationId,
      String(req.params.reviewId),
    );
    if (!review)
      throw new ApiError(404, "NOT_FOUND", "Duplicate review not found.");
    requireOwnOrManagerImportAccess(a, review.uploaderId);
    const result = await attachAgentStudentDuplicateReview({
      organizationId: a.organizationId,
      reviewId: review.id,
      actorUserId: a.userId,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    sendResponse(res, 200, "Existing Student attached to this Agent.", result);
  }),
);

agentStudentRouter.post(
  "/duplicate-review/:reviewId/reject",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAdmissionImportRole(a);
    const review = await importReviewUploader(
      a.organizationId,
      String(req.params.reviewId),
    );
    if (!review)
      throw new ApiError(404, "NOT_FOUND", "Duplicate review not found.");
    requireOwnOrManagerImportAccess(a, review.uploaderId);
    const result = await rejectAgentStudentDuplicateReview({
      organizationId: a.organizationId,
      reviewId: review.id,
      actorUserId: a.userId,
    });
    sendResponse(res, 200, "Duplicate review rejected.", result);
  }),
);

agentStudentRouter.get(
  "/",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentReadAccess(a.role, a.permissionScope);
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid Agent Student list filters.",
      );
    const result = await listAgentStudents(a.organizationId, parsed.data, a);
    sendResponse(
      res,
      200,
      "Agent Students retrieved successfully.",
      result.students,
      result.pagination,
    );
  }),
);

agentStudentRouter.get(
  "/assignees",
  withTenant("agents:manage"),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentManageAccess(a.role, a.permissionScope);
    const assignees = await listActiveAdmissionAssignees(a.organizationId);
    sendResponse(
      res,
      200,
      "Active Admission assignees retrieved successfully.",
      assignees,
    );
  }),
);

agentStudentRouter.post(
  "/:studentId/reassign",
  withTenant("agents:manage"),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentManageAccess(a.role, a.permissionScope);
    const parsed = reassignSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a valid Admission assignee.",
        parsed.error.issues,
      );
    const student = await reassignAgentStudent({
      organizationId: a.organizationId,
      studentId: String(req.params.studentId),
      newAssigneeId: parsed.data.assigneeId,
      actorUserId: a.userId,
      reason: parsed.data.reason,
      ipAddress: req.ip,
      userAgent: req.get("user-agent") ?? undefined,
    });
    sendResponse(res, 200, "Agent Student reassigned successfully.", student);
  }),
);

agentStudentRouter.patch(
  "/:studentId",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    if (a.role !== "ADMISSION")
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Organization Admin cannot update Agent Student admission status.",
      );
    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose a valid admission status.",
        parsed.error.issues,
      );
    const result = await updateAgentStudentStatus({
      organizationId: a.organizationId,
      studentId: String(req.params.studentId),
      userId: a.userId,
      role: a.role,
      permissionScope: a.permissionScope,
      statusId: parsed.data.statusId,
      remarks: parsed.data.remarks,
    });
    sendResponse(res, 200, "Agent Student admission status updated.", result);
  }),
);

agentStudentRouter.get(
  "/:studentId",
  withTenant(),
  asyncRoute(async (req, res) => {
    const a = await access(req);
    requireAgentStudentReadAccess(a.role, a.permissionScope);
    const student = await getAgentStudent(
      a.organizationId,
      String(req.params.studentId),
      a,
    );
    if (!student)
      throw new ApiError(404, "NOT_FOUND", "Agent Student not found.");
    sendResponse(res, 200, "Agent Student retrieved successfully.", student);
  }),
);

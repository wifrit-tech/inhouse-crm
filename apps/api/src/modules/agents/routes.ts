import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import {
  agentCreateSchema,
  agentListQuerySchema,
  agentStatusSchema,
  agentUpdateSchema,
  agentReferenceData,
  createAgent,
  listAgents,
  setAgentStatus,
  updateAgent,
} from "./service.js";
import { resolveAgentStudentAccess } from "./student-routes.js";
import {
  canManageAgentStudents,
  listAgentStudents,
  requireAgentStudentReadAccess,
} from "./student-service.js";

export const agentRouter = Router();
const asyncRoute =
  (handler: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
const auth = (req: Request) => (req as AuthRequest).auth!;
const auditContext = (req: Request, actorRole: string) => ({
  actorUserId: auth(req).userId,
  actorRole,
  ipAddress: req.ip,
  userAgent: req.get("user-agent") ?? undefined,
});
const agentStudentPageQuery = (req: Request) => {
  const parsed = z
    .object({
      search: z.string().trim().min(1).max(200).optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
    })
    .strict()
    .safeParse(req.query);
  if (!parsed.success)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Provide valid Agent Student list filters.",
    );
  return parsed.data;
};

const getAgentActor = async (req: Request) => {
  const a = auth(req);
  if ((req as AuthRequest).workspaceType !== "INTERNAL")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Agent records are only available in Internal CRM.",
    );
  const user = await tenantPrisma.user.findFirst({
    where: { id: a.userId, organizationId: a.organizationId, status: "ACTIVE" },
    select: { role: true },
  });
  if (!user || !["ADMISSION", "CRM_ORGANIZATION_ADMIN"].includes(user.role))
    throw new ApiError(403, "FORBIDDEN", "You cannot access Agent records.");
  return user;
};

export const assertAgentMutationRole = (
  role: string,
  scope: string | undefined,
) => {
  if (role === "CRM_ORGANIZATION_ADMIN") return;
  if (role !== "ADMISSION" || !scope || scope === "NONE")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only the Organization Admin or Admission employees with agents:manage can change Agent records.",
    );
};

const assertAgentMutation = async (req: Request) => {
  const user = await getAgentActor(req);
  const a = auth(req);
  const scope = await getUserEffectivePermissionScope(
    tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
    a.organizationId,
    a.userId,
    "agents:manage",
  );
  assertAgentMutationRole(user.role, scope);
  return user.role;
};

agentRouter.get(
  "/",
  withTenant(),
  asyncRoute(async (req, res) => {
    await getAgentActor(req);
    const parsed = agentListQuerySchema.safeParse(req.query);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid Agent list filters.",
      );
    const result = await listAgents(auth(req).organizationId, parsed.data);
    sendResponse(
      res,
      200,
      "Agents retrieved successfully.",
      result.agents,
      result.pagination,
    );
  }),
);

agentRouter.get(
  "/reference-data",
  withTenant(),
  asyncRoute(async (req, res) => {
    await getAgentActor(req);
    const a = await resolveAgentStudentAccess(req);
    const data = await agentReferenceData(
      a.organizationId,
      canManageAgentStudents(a.role, a.permissionScope) ? undefined : a.userId,
    );
    sendResponse(res, 200, "Agent form reference data retrieved.", data);
  }),
);

agentRouter.get(
  "/:agentId/students",
  withTenant(),
  asyncRoute(async (req, res) => {
    await getAgentActor(req);
    const a = await resolveAgentStudentAccess(req);
    requireAgentStudentReadAccess(a.role, a.permissionScope);
    const agent = await tenantPrisma.agent.findFirst({
      where: {
        id: String(req.params.agentId),
        organizationId: a.organizationId,
      },
      select: { id: true },
    });
    if (!agent) throw new ApiError(404, "NOT_FOUND", "Agent not found.");
    const result = await listAgentStudents(
      a.organizationId,
      { ...agentStudentPageQuery(req), agentId: agent.id },
      a,
    );
    sendResponse(
      res,
      200,
      "Agent Students retrieved successfully.",
      result.students,
      result.pagination,
    );
  }),
);

agentRouter.post(
  "/",
  withTenant(),
  asyncRoute(async (req, res) => {
    const actorRole = await assertAgentMutation(req);
    const parsed = agentCreateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid Agent details.",
        parsed.error.issues,
      );
    const agent = await createAgent(
      auth(req).organizationId,
      parsed.data,
      auditContext(req, actorRole),
    );
    sendResponse(res, 201, "Agent created successfully.", agent);
  }),
);

agentRouter.patch(
  "/:agentId",
  withTenant(),
  asyncRoute(async (req, res) => {
    const actorRole = await assertAgentMutation(req);
    const parsed = agentUpdateSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide valid Agent details.",
        parsed.error.issues,
      );
    const agent = await updateAgent(
      auth(req).organizationId,
      String(req.params.agentId),
      parsed.data,
      auditContext(req, actorRole),
    );
    if (!agent) throw new ApiError(404, "NOT_FOUND", "Agent not found.");
    sendResponse(res, 200, "Agent updated successfully.", agent);
  }),
);

agentRouter.patch(
  "/:agentId/status",
  withTenant(),
  asyncRoute(async (req, res) => {
    const actorRole = await assertAgentMutation(req);
    const parsed = agentStatusSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Provide a valid Agent status.",
      );
    const agent = await setAgentStatus(
      auth(req).organizationId,
      String(req.params.agentId),
      parsed.data.isActive,
      auditContext(req, actorRole),
    );
    if (!agent) throw new ApiError(404, "NOT_FOUND", "Agent not found.");
    sendResponse(
      res,
      200,
      parsed.data.isActive
        ? "Agent activated successfully."
        : "Agent deactivated successfully.",
      agent,
    );
  }),
);

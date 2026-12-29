import { Router, type NextFunction, type Request, type Response } from "express";
import type { AuthRequest } from "../../middleware/require-auth.js";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError, sendError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { z } from "zod";
import { CRM_PERMISSIONS } from "@crm/shared";
import { isPermissionEnabledForWorkspace } from "../../lib/access/permission-modules.js";
import {
  listAdmissionAssignees,
  employeeDirectoryQuerySchema,
  listOrganizationEmployees,
} from "./service.js";
import * as manage from "./manage-service.js";

export const employeeDirectoryRouter = Router();
const permissionUpdateSchema = z.object({ enabled: z.array(z.string().min(1)).max(200), reset: z.boolean().optional() }).strict();

employeeDirectoryRouter.get("/:employeeId/permissions", withTenant(), async (req, res) => {
  const auth = (req as AuthRequest).auth!;
  const employeeId = String(req.params.employeeId);
  const admin = await tenantPrisma.user.findFirst({ where: { id: auth.userId, organizationId: auth.organizationId, status: "ACTIVE", role: "CRM_ORGANIZATION_ADMIN" }, select: { id: true } });
  if (!admin || employeeId === auth.userId) return sendError(req, res, 403, "FORBIDDEN", "Only an Organization Admin can manage another employee's permissions.");
  const employee = await tenantPrisma.user.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null }, select: { id: true, name: true, email: true, role: true, status: true, customRoleId: true, customPermissions: { select: { permissionId: true, effect: true } }, customRole: { select: { id: true, name: true, active: true, grants: { select: { permission: true, scope: true } } } } } });
  if (!employee) return sendError(req, res, 404, "NOT_FOUND", "Employee not found.");
  const workspaceType = (req as AuthRequest).workspaceType;
  // An active custom role replaces the built-in role. SAAS keeps its earlier behaviour.
  const grants = workspaceType === "INTERNAL" && employee.customRole?.active
    ? employee.customRole.grants
    : await tenantPrisma.roleGrant.findMany({ where: { organizationId: auth.organizationId, role: employee.role }, select: { permission: true, scope: true } });
  const removed = employee.customPermissions.filter((p) => p.effect === "DENY").map((p) => p.permissionId);
  const allowed = employee.customPermissions.filter((p) => p.effect === "ALLOW").map((p) => p.permissionId);
  const scopes = new Map(grants.map((grant) => [grant.permission, grant.scope]));
  sendResponse(res, 200, "Employee permissions retrieved.", { employee: { id: employee.id, name: employee.name, email: employee.email, role: employee.customRole?.active ? employee.customRole.name : employee.role, status: employee.status }, permissions: CRM_PERMISSIONS.filter((permission) => isPermissionEnabledForWorkspace(workspaceType, permission) && permission !== "roles:manage").map((permission) => { const scope = scopes.get(permission) ?? "NONE"; const denied = removed.includes(permission); const granted = allowed.includes(permission); return { permission, scope: granted ? "ALL" as const : scope, effective: granted || (scope !== "NONE" && !denied), effect: denied ? "DENY" as const : granted ? "ALLOW" as const : null }; }), removed, allowed });
});

employeeDirectoryRouter.put("/:employeeId/permissions", withTenant(), async (req, res) => {
  const auth = (req as AuthRequest).auth!;
  const employeeId = String(req.params.employeeId);
  const parsed = permissionUpdateSchema.safeParse(req.body);
  if (!parsed.success) return sendError(req, res, 400, "VALIDATION_ERROR", "Please provide valid permission settings.");
  const admin = await tenantPrisma.user.findFirst({ where: { id: auth.userId, organizationId: auth.organizationId, status: "ACTIVE", role: "CRM_ORGANIZATION_ADMIN" }, select: { id: true } });
  if (!admin || employeeId === auth.userId) return sendError(req, res, 403, "FORBIDDEN", "Only an administrator can manage another employee's permissions.");
  const workspaceType = (req as AuthRequest).workspaceType;
  if (parsed.data.enabled.some((permission) => permission === "roles:manage" || !CRM_PERMISSIONS.includes(permission as typeof CRM_PERMISSIONS[number]) || !isPermissionEnabledForWorkspace(workspaceType, permission))) return sendError(req, res, 403, "FORBIDDEN", "Permission management is reserved for organization administrators.");
  let result: { employee: { id: string; name: string; email: string; role: string; status: string }; permissions: Array<{ permission: string; scope: string; effective: boolean; effect: "ALLOW" | "DENY" | null }>; removed: string[]; allowed: string[] } | null;
  try {
  result = await tenantTransaction(auth.organizationId, async (tx) => {
    const employee = await tx.user.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null }, select: { id: true, name: true, email: true, role: true, status: true, customRole: { select: { active: true, name: true, grants: { select: { permission: true, scope: true } } } } } });
    if (!employee) return null;
    if (employee.role === "CRM_ORGANIZATION_ADMIN") throw new Error("ADMIN_CUSTOM_FORBIDDEN");
    const grants = workspaceType === "INTERNAL" && employee.customRole?.active
      ? employee.customRole.grants
      : await tx.roleGrant.findMany({ where: { organizationId: auth.organizationId, role: employee.role }, select: { permission: true, scope: true } });
    const scopes = new Map(grants.map((g) => [g.permission, g.scope]));
    const baseline = new Set([...scopes].filter(([, scope]) => scope !== "NONE").map(([permission]) => permission));
    const enabled = new Set(parsed.data.enabled);
    const overrides = parsed.data.reset ? [] : [
      ...[...baseline].filter((permission) => !enabled.has(permission)).map((permission) => ({ permissionId: permission, effect: "DENY" as const })),
      ...[...enabled].filter((permission) => !baseline.has(permission)).map((permission) => ({ permissionId: permission, effect: "ALLOW" as const })),
    ];
    const oldValue = await tx.userPermission.findMany({ where: { organizationId: auth.organizationId, userId: employee.id }, select: { permissionId: true, effect: true } });
    await tx.userPermission.deleteMany({ where: { organizationId: auth.organizationId, userId: employee.id } });
    if (overrides.length) await tx.userPermission.createMany({ data: overrides.map(({ permissionId, effect }) => ({ organizationId: auth.organizationId, userId: employee.id, permissionId, effect, grantedBy: auth.userId })) });
    await tx.user.update({ where: { id: employee.id }, data: { permissionMode: "INHERIT" } });
    await tx.auditLog.create({ data: { organizationId: auth.organizationId, actorUserId: auth.userId, action: "USER_PERMISSIONS_CHANGED", recordType: "User", recordId: employee.id, metadata: { oldValue, newValue: overrides } } });
    const role = employee.customRole?.active ? employee.customRole.name : employee.role;
    return { employee: { id: employee.id, name: employee.name, email: employee.email, role, status: employee.status }, permissions: CRM_PERMISSIONS.filter((permission) => isPermissionEnabledForWorkspace(workspaceType, permission) && permission !== "roles:manage").map((permission) => { const scope = scopes.get(permission) ?? "NONE"; const override = overrides.find((item) => item.permissionId === permission); const granted = override?.effect === "ALLOW"; const denied = override?.effect === "DENY"; return { permission, scope: granted ? "ALL" : scope, effective: granted || (scope !== "NONE" && !denied), effect: override?.effect ?? null }; }), removed: overrides.filter((item) => item.effect === "DENY").map((item) => item.permissionId), allowed: overrides.filter((item) => item.effect === "ALLOW").map((item) => item.permissionId) };
  });
  } catch (error) {
    if (error instanceof Error && error.message === "ADMIN_CUSTOM_FORBIDDEN") return sendError(req, res, 403, "FORBIDDEN", "Organization administrators' permissions cannot be edited.");
    throw error;
  }
  if (!result) return sendError(req, res, 404, "NOT_FOUND", "Employee not found.");
  sendResponse(res, 200, "Employee permissions updated.", result);
});

employeeDirectoryRouter.get("/", withTenant("users:manage"), async (req, res) => {
  const parsed = employeeDirectoryQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    sendError(
      req,
      res,
      400,
      "VALIDATION_ERROR",
      "Please provide valid employee list filters.",
      parsed.error.issues.map((issue) => ({
        field: issue.path.map(String).join(".") || "query",
        message: issue.message,
      })),
    );
    return;
  }

  const auth = (req as AuthRequest).auth!;
  const result = await listOrganizationEmployees(
    auth.organizationId,
    auth.userId,
    parsed.data,
  );

  sendResponse(
    res,
    200,
    result.employees.length
      ? "Organization employees retrieved successfully."
      : "No employees match the requested filters.",
    result.employees,
    result.pagination,
  );
});

employeeDirectoryRouter.get("/admission-assignees", withTenant("applications:manage"), async (req, res) => {
  const auth = (req as AuthRequest).auth!;
  const manager = await tenantPrisma.user.findFirst({ where: { id: auth.userId, organizationId: auth.organizationId, status: "ACTIVE" }, select: { role: true } });
  if (manager?.role !== "CRM_ORGANIZATION_ADMIN" || req.recordScope !== "ALL") {
    sendError(req, res, 403, "FORBIDDEN", "Only an Organization Admin can manage Admission assignments.");
    return;
  }
  const employees = await listAdmissionAssignees(auth.organizationId);
  sendResponse(res, 200, "Admission employees retrieved.", employees.map(({ _count, ...employee }) => ({ ...employee, assignedCollegeCount: _count.collegeAccess })));
});

/** Employee Management exists only in INTERNAL workspaces and covers every employee, so it needs organization-wide access. */
const manageEmployees = [
  withTenant("users:manage"),
  (req: Request, res: Response, next: NextFunction) => {
    if ((req as AuthRequest).workspaceType === "INTERNAL" && req.recordScope === "ALL") return next();
    sendError(req, res, 403, "FORBIDDEN", "You do not have permission to manage employees.");
  },
];
const passwordLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 60,
  keyGenerator: (req) => (req as AuthRequest).auth?.userId ?? ipKeyGenerator(req.ip ?? "unknown"),
  standardHeaders: true,
  legacyHeaders: false,
});
const actor = (req: Request): manage.EmployeeActor => {
  const { organizationId, userId } = (req as AuthRequest).auth!;
  return { organizationId, userId, ipAddress: req.ip, userAgent: req.get("user-agent")?.slice(0, 500) };
};
const parseInput = <T extends z.ZodType>(schema: T, value: unknown): z.output<T> => {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Please check the details and try again.",
    parsed.error.issues.map((issue) => ({ field: issue.path.map(String).join("."), message: issue.message })));
};

employeeDirectoryRouter.get("/manage", ...manageEmployees, async (req, res) => {
  const { items, meta } = await manage.listManagedEmployees(actor(req), parseInput(manage.managedEmployeesQuerySchema, req.query));
  sendResponse(res, 200, "Employees retrieved.", items, meta);
});

employeeDirectoryRouter.get("/manage/options", ...manageEmployees, async (req, res) => {
  sendResponse(res, 200, "Employee options retrieved.", await manage.employeeOptions(actor(req)));
});

employeeDirectoryRouter.post("/", ...manageEmployees, passwordLimiter, async (req, res) => {
  const created = await manage.createEmployee(actor(req), parseInput(manage.createEmployeeSchema, req.body));
  sendResponse(res, 201, created.emailSent ? "Employee added." : "Employee added, but the login email could not be sent.", created);
});

employeeDirectoryRouter.get("/:employeeId/summary", ...manageEmployees, async (req, res) => {
  sendResponse(res, 200, "Employee summary retrieved.", await manage.employeeSummary(actor(req), String(req.params.employeeId)));
});

employeeDirectoryRouter.patch("/:employeeId", ...manageEmployees, async (req, res) => {
  await manage.updateEmployee(actor(req), String(req.params.employeeId), parseInput(manage.updateEmployeeSchema, req.body));
  sendResponse(res, 200, "Employee updated.", null);
});

employeeDirectoryRouter.put("/:employeeId/status", ...manageEmployees, async (req, res) => {
  const { status } = parseInput(manage.employeeStatusSchema, req.body);
  await manage.setEmployeeStatus(actor(req), String(req.params.employeeId), status);
  sendResponse(res, 200, status === "ACTIVE" ? "Employee activated." : "Employee deactivated.", null);
});

employeeDirectoryRouter.put("/:employeeId/password", ...manageEmployees, passwordLimiter, async (req, res) => {
  const { password } = parseInput(manage.employeePasswordSchema, req.body);
  await manage.resetEmployeePassword(actor(req), String(req.params.employeeId), password);
  sendResponse(res, 200, "Password changed.", null);
});

employeeDirectoryRouter.post("/:employeeId/password/reveal", ...manageEmployees, passwordLimiter, async (req, res) => {
  const password = await manage.revealEmployeePassword(actor(req), String(req.params.employeeId));
  res.setHeader("Cache-Control", "no-store");
  sendResponse(res, 200, "Password retrieved.", { password });
});

employeeDirectoryRouter.post("/:employeeId/login-details", ...manageEmployees, passwordLimiter, async (req, res) => {
  await manage.resendLoginDetails(actor(req), String(req.params.employeeId));
  sendResponse(res, 200, "Login details sent.", null);
});

employeeDirectoryRouter.delete("/:employeeId", ...manageEmployees, async (req, res) => {
  await manage.deleteEmployee(actor(req), String(req.params.employeeId));
  sendResponse(res, 200, "Employee deleted.", null);
});

employeeDirectoryRouter.use((req, res) => {
  sendError(
    req,
    res,
    404,
    "NOT_FOUND",
    "The requested employee directory route was not found.",
  );
});

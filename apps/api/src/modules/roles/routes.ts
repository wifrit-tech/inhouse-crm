import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  CRM_PERMISSIONS,
  CRM_ROLES,
  INTERNAL_CRM_ROLES,
  customRoleCodeSchema,
} from "@crm/shared";
import type { Role } from "../../generated/prisma/enums.js";
import { withTenant } from "../../middleware/with-tenant.js";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { PermissionModuleError } from "../../lib/access/permission-modules.js";
import * as service from "./service.js";
import { sendResponse } from "../../lib/response.js";
export const rolesRouter = Router();
const roleSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: customRoleCodeSchema,
  description: z.string().trim().max(500).nullish(),
});
const updateSchema = roleSchema
  .partial()
  .extend({ active: z.boolean().optional() });
const grantsSchema = z.object({
  grants: z
    .array(
      z.object({
        permission: z.enum(CRM_PERMISSIONS),
        scope: z.enum(["ALL", "TEAM", "SELF", "NONE"]),
      }),
    )
    .max(100),
});
const org = (req: Request) => (req as AuthRequest).auth!.organizationId;
const workspaceType = (req: Request) => (req as AuthRequest).workspaceType;
const roleId = (req: Request) => String(req.params.id);
const builtInRoles = new Set<string>([...CRM_ROLES, ...INTERNAL_CRM_ROLES]);
const builtInRole = (value: string): Role | null =>
  builtInRoles.has(value) ? (value as Role) : null;
const orgAdminOnly = (req: Request, res: Response, next: NextFunction) => {
  void (async () => {
    const auth = (req as AuthRequest).auth!;
    const account = await tenantPrisma.user.findFirst({
      where: { id: auth.userId, status: "ACTIVE" },
      select: { role: true },
    });
    if (account?.role !== "CRM_ORGANIZATION_ADMIN") {
      res.status(403).json({
        error: "FORBIDDEN",
        message: "Only the organization administrator can manage roles.",
      });
      return;
    }
    next();
  })().catch(next);
};
rolesRouter.get("/", withTenant("roles:manage"), orgAdminOnly, async (req, res) => {
  const result = await service.listRoles(org(req), workspaceType(req));
  const permissionsCount = result.permissions.length;
  const customRolesCount = result.customRoles.length;
  const message = permissionsCount === 0 && customRolesCount === 0
    ? "No permissions or custom roles found. The data is empty."
    : customRolesCount === 0
      ? "Permissions fetched successfully. No custom roles found."
      : permissionsCount === 0
        ? "Custom roles fetched successfully. No permissions found."
        : "Permissions and custom roles fetched successfully. Data is available.";
  sendResponse(res, 200, message, result, { permissionsCount, customRolesCount });
});
rolesRouter.post("/", withTenant("roles:manage"), orgAdminOnly, async (req, res) => {
  const input = roleSchema.safeParse(req.body);
  if (!input.success) {
    res
      .status(400)
      .json({ error: "VALIDATION_ERROR", message: "Please provide valid custom role details.", issues: input.error.issues });
    return;
  }
  try {
    res
      .status(201)
      .json({ item: await service.createRole(org(req), input.data), message: "Custom role created successfully." });
  } catch {
    res.status(409).json({ error: "ROLE_EXISTS", message: "A custom role with this name or code already exists." });
  }
});
rolesRouter.patch("/:id", withTenant("roles:manage"), orgAdminOnly, async (req, res) => {
  const input = updateSchema.safeParse(req.body);
  if (!input.success) {
    res
      .status(400)
      .json({ error: "VALIDATION_ERROR", message: "Please provide valid role update details.", issues: input.error.issues });
    return;
  }
  const item = await service.updateRole(org(req), roleId(req), input.data, (req as AuthRequest).auth!.userId);
  if (!item) {
    res.status(404).json({ error: "NOT_FOUND", message: "Custom role not found." });
    return;
  }
  res.json({ item, message: "Custom role updated successfully." });
});
rolesRouter.put("/:id/grants", withTenant("roles:manage"), orgAdminOnly, async (req, res) => {
  const input = grantsSchema.safeParse(req.body);
  if (!input.success) {
    res
      .status(400)
      .json({ error: "VALIDATION_ERROR", message: "Please provide valid role permissions.", issues: input.error.issues });
    return;
  }
  let item;
  const role = builtInRole(roleId(req));
  const grants = input.data.grants.filter((grant) => grant.scope !== "NONE");
  if (
    role &&
    role !== "CRM_ORGANIZATION_ADMIN" &&
    grants.some((grant) => grant.permission === "roles:manage")
  ) {
    res.status(400).json({
      error: "VALIDATION_ERROR",
      message: "Only the organization admin can be granted roles:manage.",
    });
    return;
  }
  try {
    item = role
      ? await service.replaceRoleGrants(org(req), role, grants, workspaceType(req), (req as AuthRequest).auth!.userId)
      : await service.replaceGrants(
          org(req),
          roleId(req),
          input.data.grants,
          workspaceType(req),
          (req as AuthRequest).auth!.userId,
        );
  } catch (error) {
    if (error instanceof PermissionModuleError) {
      res.status(400).json({
        error: "PERMISSION_MODULE_NOT_ENABLED",
        message: "One or more permissions are not available for this workspace.",
        permissions: error.permissions,
      });
      return;
    }
    throw error;
  }
  if (!item) {
    res.status(404).json({ error: "NOT_FOUND", message: "Custom role not found." });
    return;
  }
  res.json({ item, message: "Role permissions updated successfully." });
});
rolesRouter.delete("/:id", withTenant("roles:manage"), orgAdminOnly, async (req, res) => {
  try {
    if (!(await service.deleteRole(org(req), roleId(req)))) {
      res.status(404).json({ error: "NOT_FOUND", message: "Custom role not found." });
      return;
    }
    res.status(204).send();
  } catch (error) {
    if (error instanceof Error && error.message === "ROLE_IN_USE") {
      res.status(409).json({ error: "ROLE_IN_USE", message: "This custom role is assigned to employees and cannot be deleted." });
      return;
    }
    throw error;
  }
});
rolesRouter.put(
  "/:id/users/:userId",
  withTenant("users:manage"),
  async (req, res) => {
    if (String(req.params.userId) === (req as AuthRequest).auth!.userId) {
      res.status(403).json({ error: "FORBIDDEN", message: "You cannot change your own department or permissions." });
      return;
    }
    let item;
    try {
      item = await service.assignRole(
        org(req),
        String(req.params.userId),
        roleId(req),
        workspaceType(req),
        (req as AuthRequest).auth!.userId,
      );
    } catch (error) {
      if (error instanceof Error && error.message === "ADMIN_ROLE_ASSIGN_FORBIDDEN") {
        res.status(403).json({ error: "FORBIDDEN", message: "An organization administrator cannot be assigned a custom department." });
        return;
      }
      if (error instanceof PermissionModuleError) {
        res.status(400).json({
          error: "PERMISSION_MODULE_NOT_ENABLED",
          message: "One or more permissions are not available for this workspace.",
          permissions: error.permissions,
        });
        return;
      }
      throw error;
    }
    if (!item) {
      res.status(404).json({ error: "NOT_FOUND", message: "Employee or custom role not found." });
      return;
    }
    res.json({ item, message: "Role assigned to employee successfully." });
  },
);

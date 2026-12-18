import type { NextFunction, Request, Response } from "express";
import { runWithTenant, tenantPrisma } from "../../lib/prisma.js";
import { requireAuth, type AuthRequest } from "../../middleware/require-auth.js";
import { LeadApiError, sendLeadFailure } from "./http.js";
import { isPermissionEnabledForWorkspace } from "../../lib/access/permission-modules.js";
import { resolvePermissionScope } from "../../lib/access/effective-permissions.js";

export const assertMarkLostPermission = (scope: string) => {
  if (scope === "NONE") throw new LeadApiError(403, "FORBIDDEN", "You do not have permission to perform this action");
};

const respondAuthFailure = (
  _req: Request,
  res: Response,
  status: number,
) => {
  sendLeadFailure(res, status, {
    success: false,
    message:
      status === 401
        ? "Authentication required"
        : "You do not have permission to perform this action",
    code: status === 401 ? "UNAUTHORIZED" : "FORBIDDEN",
  });
};

export const withLeadPermission = (permission: string) => Object.assign(
  (req: Request, res: Response, next: NextFunction) => {
    requireAuth(
      req,
      res,
      () => {
        const authRequest = req as AuthRequest;
        const auth = authRequest.auth!;
        if (
          !isPermissionEnabledForWorkspace(
            authRequest.workspaceType,
            permission,
          )
        ) {
          respondAuthFailure(req, res, 403);
          return;
        }
        void runWithTenant(auth.organizationId, async () => {
          const user = await tenantPrisma.user.findFirst({
            where: { id: auth.userId, status: "ACTIVE" },
            select: {
              role: true,
              studentProfile: { select: { id: true } },
              organization: { select: { status: true } },
              customRole: {
                select: {
                  active: true,
                  grants: {
                    where: { permission },
                    select: { scope: true },
                    take: 1,
                  },
                },
              },
            },
          });
          if (!user || user.organization.status !== "ACTIVE") {
            respondAuthFailure(req, res, 401);
            return;
          }
          // Student login accounts are never staff.
          if (user.role === "STUDENT" || user.studentProfile) {
            respondAuthFailure(req, res, 403);
            return;
          }

          const customRole = user.customRole?.active
            ? user.customRole
            : undefined;
          const grant = customRole
            ? customRole.grants[0]
            : await tenantPrisma.roleGrant.findUnique({
                where: {
                  organizationId_role_permission: {
                    organizationId: auth.organizationId,
                    role: user.role,
                    permission,
                  },
                },
                select: { scope: true },
              });
          const effectiveScope = resolvePermissionScope({
            permission,
            customRoleActive: Boolean(customRole),
            departmentGrant: customRole || !grant ? null : { ...grant, permission },
            customRoleGrant: customRole && grant ? { ...grant, permission } : null,
          });
          if (!grant || effectiveScope === "NONE") {
            respondAuthFailure(req, res, 403);
            return;
          }
          req.recordScope = effectiveScope;
          next();
        }).catch(next);
      },
      respondAuthFailure,
    );
  },
  { permissionResolver: true, permission },
);

export const hasLeadPermission = async (
  organizationId: string,
  userId: string,
  permission: string,
  workspaceType: string | null | undefined,
) => {
  if (!isPermissionEnabledForWorkspace(workspaceType, permission))
    return "NONE" as const;
  return runWithTenant(organizationId, async () => {
    const user = await tenantPrisma.user.findFirst({
      where: { id: userId, status: "ACTIVE" },
      select: { role: true, organization: { select: { status: true } }, customRole: { select: { active: true, grants: { where: { permission }, select: { scope: true }, take: 1 } } } },
    });
    if (!user || user.organization.status !== "ACTIVE") return "NONE" as const;
    const grant = user.customRole?.active ? user.customRole.grants[0] : await tenantPrisma.roleGrant.findUnique({
      where: { organizationId_role_permission: { organizationId, role: user.role, permission } }, select: { scope: true },
    });
    return resolvePermissionScope({
      permission,
      customRoleActive: Boolean(user.customRole?.active),
      departmentGrant: user.customRole?.active || !grant ? null : { ...grant, permission },
      customRoleGrant: user.customRole?.active && grant ? { ...grant, permission } : null,
    });
  });
};

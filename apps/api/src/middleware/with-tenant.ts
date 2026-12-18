import type { NextFunction, Request, Response } from "express";
import { runWithTenant, tenantPrisma } from "../lib/prisma.js";
import { requireAuth, type AuthRequest } from "./require-auth.js";
import { sendError } from "../lib/errors.js";
import { isPermissionEnabledForWorkspace } from "../lib/access/permission-modules.js";
import { resolvePermissionScope } from "../lib/access/effective-permissions.js";
declare global {
  namespace Express {
    interface Request {
      recordScope?: "ALL" | "TEAM" | "SELF" | "NONE";
    }
  }
}
export const withTenant =
  (permission?: string) => Object.assign(
  (req: Request, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      void (async () => {
        const auth = (req as AuthRequest).auth!;
        const workspaceType = (req as AuthRequest).workspaceType;
        if (
          permission &&
          !isPermissionEnabledForWorkspace(workspaceType, permission)
        ) {
          sendError(
            req,
            res,
            403,
            "FORBIDDEN",
            "You do not have permission to access this resource.",
          );
          return;
        }
        await runWithTenant(auth.organizationId, async () => {
          const live = await tenantPrisma.user.findFirst({
            where: { id: auth.userId, status: "ACTIVE" },
            select: {
              id: true,
              role: true,
              mustChangePassword: true,
              studentProfile: { select: { id: true } },
              organization: { select: { status: true, workspaceType: true } },
            },
          });
          if (!live || live.organization.status !== "ACTIVE") {
            sendError(req, res, 401, "UNAUTHORIZED", "Your session has expired. Please log in again.");
            return;
          }
          // Student login accounts are never staff: only the student portal
          // and the auth endpoints are available to them.
          if (live.role === "STUDENT" || live.studentProfile) {
            const path = req.originalUrl.split("?")[0] ?? "";
            if (
              live.organization.workspaceType === "INTERNAL" &&
              live.mustChangePassword &&
              path.startsWith("/api/student")
            ) {
              sendError(
                req,
                res,
                403,
                "PASSWORD_CHANGE_REQUIRED",
                "Change your temporary password before opening the student portal.",
              );
              return;
            }
            if (
              !path.startsWith("/api/student") &&
              !path.startsWith("/api/auth")
            ) {
              sendError(
                req,
                res,
                403,
                "FORBIDDEN",
                "This area is for staff. Students can use the student portal.",
              );
              return;
            }
          }
          if (permission) {
            const custom = await tenantPrisma.user.findFirst({
              where: { id: auth.userId, customRole: { active: true } },
              select: {
                customRole: {
                  select: {
                    grants: { where: { permission }, select: { scope: true } },
                  },
                },
              },
            });
            const grant = custom?.customRole
              ? custom.customRole.grants[0]
              : await tenantPrisma.roleGrant.findUnique({
                  where: {
                    organizationId_role_permission: {
                      organizationId: auth.organizationId,
                      role: live.role,
                      permission,
                    },
                  },
                });
            const effectiveScope = resolvePermissionScope({
              permission,
              departmentGrant: custom?.customRole || !grant ? null : { ...grant, permission },
              customRoleActive: Boolean(custom?.customRole),
              customRoleGrant: custom?.customRole && grant ? { ...grant, permission } : null,
            });
            if (!grant || effectiveScope === "NONE") {
              sendError(req, res, 403, "FORBIDDEN", "You do not have permission to access this resource.");
              return;
            }
            req.recordScope = effectiveScope;
          }
          next();
        });
      })().catch(next);
    });
  },
  { permissionResolver: Boolean(permission), permission },
);
export const tenantIdFromRequest = (req: Request) =>
  (req as AuthRequest).auth!.organizationId;

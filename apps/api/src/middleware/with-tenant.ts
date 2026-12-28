import type { NextFunction, Request, Response } from "express";
import { runWithTenant, tenantPrisma } from "../lib/prisma.js";
import { requireAuth, type AuthRequest } from "./require-auth.js";
import { sendError } from "../lib/errors.js";
import { isPermissionEnabledForWorkspace } from "../lib/access/permission-modules.js";
import { getUserEffectivePermissionScope } from "../lib/access/effective-permissions.js";
import { ACCESS_COOKIE } from "../lib/cookies.js";
import { verifyAccessToken } from "../lib/tokens.js";
import { isAdmissionRoleSecurityApiAllowed } from "./admission-role-boundary.js";
declare global {
  namespace Express {
    interface Request {
      recordScope?: "ALL" | "TEAM" | "SELF" | "NONE";
    }
  }
}
export const withTenant =
  (permission?: string | readonly string[]) => Object.assign(
  (req: Request, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      void (async () => {
        const authRequest = req as AuthRequest;
        const auth = authRequest.auth ?? verifyAccessToken(req.cookies?.[ACCESS_COOKIE] ?? "");
        authRequest.auth = auth;
        const workspaceType = (req as AuthRequest).workspaceType;
        const requiredPermissions = permission
          ? typeof permission === "string" ? [permission] : permission
          : [];
        if (
          requiredPermissions.length &&
          !requiredPermissions.some((item) =>
            isPermissionEnabledForWorkspace(workspaceType, item),
          )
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
          if (
            live.role === "ADMISSION" &&
            isAdmissionRoleSecurityApiAllowed(
              req.method,
              req.originalUrl.split("?")[0] ?? req.path,
            )
          ) {
            next();
            return;
          }
          if (requiredPermissions.length) {
            const orderedPermissions = [...requiredPermissions].sort(
              (left, right) =>
                Number(right === "applications:manage") -
                Number(left === "applications:manage"),
            );
            const resolvedPermissions = await Promise.all(
              orderedPermissions.map(async (item) => ({
                permission: item,
                scope: await getUserEffectivePermissionScope(
                  tenantPrisma as unknown as import("../generated/prisma/client.js").PrismaClient,
                  auth.organizationId,
                  auth.userId,
                  item,
                ),
              })),
            );
            const granted = resolvedPermissions.find(
              ({ scope }) => scope !== "NONE",
            );
            if (!granted) {
              sendError(req, res, 403, "FORBIDDEN", "You do not have permission to access this resource.");
              return;
            }
            req.recordScope = granted.scope;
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

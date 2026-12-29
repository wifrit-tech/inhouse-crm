import type { NextFunction, Request, Response } from "express";
import { runWithTenant, tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { requireAuth, type AuthRequest } from "../../middleware/require-auth.js";
import { LeadApiError, sendLeadFailure } from "./http.js";
import { isPermissionEnabledForWorkspace } from "../../lib/access/permission-modules.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { ACCESS_COOKIE } from "../../lib/cookies.js";
import { verifyAccessToken } from "../../lib/tokens.js";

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
        const auth = authRequest.auth ?? verifyAccessToken(req.cookies?.[ACCESS_COOKIE] ?? "");
        authRequest.auth = auth;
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

          const effectiveScope = await getUserEffectivePermissionScope(
            tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
            auth.organizationId,
            auth.userId,
            permission,
          );
          if (effectiveScope === "NONE") {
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
  // Row-level security hides the organization itself unless the tenant is set, which only tenantTransaction does for it.
  return tenantTransaction(organizationId, async (tx) => {
    const organization = await tx.organization.findFirst({ where: { id: organizationId, status: "ACTIVE" }, select: { id: true } });
    if (!organization) return "NONE" as const;
    return getUserEffectivePermissionScope(tx, organizationId, userId, permission);
  });
};

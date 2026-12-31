import { Router, type Request, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import QRCode from "qrcode";
import {
  CRM_PERMISSIONS,
  assignableRolesForWorkspace,
  inviteSchema,
  loginSchema,
  mfaCodeSchema,
  mfaDisableSchema,
  PASSWORD_HINT,
  passwordSchema,
  tokenPasswordSchema,
} from "@crm/shared";
import {
  clearLinkCookie,
  clearSessionCookies,
  INVITE_LINK_COOKIE,
  MFA_COOKIE,
  REFRESH_COOKIE,
  RESET_LINK_COOKIE,
  setLinkCookie,
  setMfaCookie,
  setSessionCookies,
} from "../../lib/cookies.js";
import { challengeToken, env } from "../../lib/tokens.js";
import { prisma, tenantPrisma } from "../../lib/prisma.js";
import {
  requireAuth,
  type AuthRequest,
} from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { filterPermissionsForWorkspace } from "../../lib/access/permission-modules.js";
import * as service from "./service.js";
import { sendResponse } from "../../lib/response.js";
import { sendListResponse } from "../../lib/response.js";
import { addWorkspaceType } from "./profile-response.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
export const authRouter = Router();
const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});
const accountLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  keyGenerator: (req) =>
    String(req.body?.email ?? "unknown")
      .trim()
      .toLowerCase(),
  standardHeaders: true,
  legacyHeaders: false,
});
// Every signed-in user refreshes about every 15 minutes, often from one shared
// address, so this must not use up the stricter sign-in limit above.
const refreshLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
// Setting and sending student logins must not use up the shared sign-in limit above.
const studentLoginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 60,
  keyGenerator: (req) => (req as AuthRequest).auth?.userId ?? ipKeyGenerator(req.ip ?? "unknown"),
  standardHeaders: true,
  legacyHeaders: false,
});
const meta = (req: Request) => ({
  ipAddress: req.ip,
  userAgent: req.get("user-agent")?.slice(0, 500),
});
const parse = <T>(
  schema: {
    safeParse(value: unknown): { success: true; data: T } | { success: false };
  },
  body: unknown,
): T | undefined => {
  const result = schema.safeParse(body);
  return result.success ? result.data : undefined;
};
const userId = (req: Request) => (req as AuthRequest).auth!.userId;
const organizationId = (req: Request) =>
  (req as AuthRequest).auth!.organizationId;
authRouter.post("/login", limiter, accountLimiter, async (req, res) => {
  const input = parse(loginSchema, req.body);
  if (!input) {
    res
      .status(400)
      .json({
        error: "VALIDATION_ERROR",
        message: "Please provide a valid email address and password.",
      });
    return;
  }
  try {
    const result = await service.login(input.email, input.password, meta(req));
    if (result.mfaRequired) {
      setMfaCookie(res, challengeToken(result.userId));
      res
        .status(200)
        .json({
          mfaRequired: true,
          message: "Additional MFA verification is required.",
        });
      return;
    }
    setSessionCookies(res, result.accessToken, result.refreshToken);
    sendResponse(res, 200, "Organization user logged in successfully.", {
      tokenType:
        result.user.role === "organization_admin"
          ? "organization_admin"
          : "employee",
      expiresAt: result.expiresAt,
      user: result.user,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "USER_NOT_FOUND") {
      res
        .status(404)
        .json({
          error: "USER_NOT_FOUND",
          message: "No account found with this email.",
        });
      return;
    }
    if (error instanceof Error && error.message === "INVALID_PASSWORD") {
      res
        .status(401)
        .json({
          error: "INVALID_PASSWORD",
          message: "Incorrect password. Please try again.",
        });
      return;
    }
    throw error;
  }
});
authRouter.post("/mfa/verify", limiter, async (req, res) => {
  const input = parse(mfaCodeSchema, req.body);
  const challenge = req.cookies?.[MFA_COOKIE] as string | undefined;
  if (!input || !challenge) {
    res
      .status(401)
      .json({
        error: "INVALID_MFA_CHALLENGE",
        message:
          "The MFA challenge is invalid or expired. Please log in again.",
      });
    return;
  }
  try {
    const session = await service.verifyMfa(challenge, input.code, meta(req));
    clearSessionCookies(res);
    setSessionCookies(res, session.accessToken, session.refreshToken);
    sendResponse(res, 200, "Organization user logged in successfully.", {
      tokenType:
        session.user.role === "organization_admin"
          ? "organization_admin"
          : "employee",
      expiresAt: session.expiresAt,
      user: session.user,
    });
  } catch {
    clearSessionCookies(res);
    res
      .status(401)
      .json({
        error: "INVALID_MFA_CHALLENGE",
        message:
          "The MFA challenge is invalid or expired. Please log in again.",
      });
  }
});
authRouter.post("/refresh", refreshLimiter, async (req, res) => {
  try {
    const session = await service.rotate(
      req.cookies?.[REFRESH_COOKIE] as string | undefined,
      meta(req),
    );
    setSessionCookies(res, session.accessToken, session.refreshToken);
    res
      .status(200)
      .json({ ok: true, message: "Session refreshed successfully." });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_REFRESH_TOKEN") {
      clearSessionCookies(res);
      res.status(401).json({
        error: "INVALID_SESSION",
        message: "Your authentication session has expired. Please log in again.",
      });
      return;
    }
    throw error;
  }
});
authRouter.post("/logout", async (req, res) => {
  await service.logout(req.cookies?.[REFRESH_COOKIE] as string | undefined);
  clearSessionCookies(res);
  res
    .status(200)
    .json({ ok: true, message: "Organization logout successful." });
});
// Opening an emailed link must not use up the stricter sign-in limit above.
const linkLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
});
/**
 * Emailed links arrive here first. The token moves into a short-lived HttpOnly cookie and the browser goes on to
 * a clean address. The token is only checked, never used up, and is never logged or put in the next address.
 */
const openEmailLink = (page: string, type: "INVITATION" | "PASSWORD_RESET", cookie: string) =>
  async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const token = typeof req.query.token === "string" ? req.query.token.trim() : "";
    let result = "";
    try {
      const usable = token.length >= 32 && token.length <= 512 && (await service.isEmailLinkUsable(token, type));
      if (!usable) result = "?link=invalid";
    } catch {
      // Always redirect: the shared error reply repeats the request address, which still holds the token here.
      result = "?link=unavailable";
    }
    if (result) clearLinkCookie(res, cookie);
    else setLinkCookie(res, cookie, token);
    res.redirect(303, `${env.FRONTEND_URL}${page}${result}`);
  };
/** The token comes from the link cookie. A token in the request still works for existing API clients. */
const withLinkToken = (req: Request, cookie: string) => ({
  ...req.body,
  token: req.body?.token || req.cookies?.[cookie],
});
authRouter.get("/accept-invite/open", linkLimiter, openEmailLink("/accept-invite", "INVITATION", INVITE_LINK_COOKIE));
authRouter.get("/reset-password/open", linkLimiter, openEmailLink("/reset-password", "PASSWORD_RESET", RESET_LINK_COOKIE));
authRouter.post("/accept-invite", limiter, async (req, res) => {
  const input = parse(tokenPasswordSchema, withLinkToken(req, INVITE_LINK_COOKIE));
  if (!input) {
    res
      .status(400)
      .json({
        error: "VALIDATION_ERROR",
        message:
          "Please provide a valid invitation token, password, and matching confirmation password.",
      });
    return;
  }
  try {
    const session = await service.acceptInvite(
      input.token,
      input.password,
      meta(req),
    );
    clearLinkCookie(res, INVITE_LINK_COOKIE);
    setSessionCookies(res, session.accessToken, session.refreshToken);
    sendResponse(res, 200, "Invitation accepted successfully.", {
      tokenType:
        session.user.role === "organization_admin"
          ? "organization_admin"
          : "employee",
      expiresAt: session.expiresAt,
      user: session.user,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_LINK") {
      res
        .status(400)
        .json({
          error: "INVALID_LINK",
          message: "Invitation token is invalid, expired, or already accepted.",
        });
      return;
    }
    throw error;
  }
});
authRouter.post("/forgot-password", limiter, async (req, res) => {
  const email =
    typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
  if (email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    try {
      await service.requestPasswordReset(email);
    } catch {
      /* Generic response avoids account and mail-provider disclosure. */
    }
  }
  res
    .status(202)
    .json({
      ok: true,
      message:
        "If the account exists, password reset instructions will be sent.",
    });
});
authRouter.post("/reset-password", limiter, async (req, res) => {
  const input = parse(tokenPasswordSchema, withLinkToken(req, RESET_LINK_COOKIE));
  if (!input) {
    res
      .status(400)
      .json({
        error: "VALIDATION_ERROR",
        message:
          "Please provide a valid reset token, password, and matching confirmation password.",
      });
    return;
  }
  try {
    await service.resetPassword(input.token, input.password);
    clearLinkCookie(res, RESET_LINK_COOKIE);
    clearSessionCookies(res);
    res.status(200).json({ ok: true, message: "Password reset successfully." });
  } catch {
    res
      .status(400)
      .json({
        error: "INVALID_LINK",
        message: "Password reset token is invalid, expired, or already used.",
      });
  }
});
// With `password` this sets a student's temporary password. With `share` instead,
// it returns or emails the saved one and changes nothing.
authRouter.post(
  "/set-password",
  requireAuth,
  studentLoginLimiter,
  async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const { leadId, password, sendByEmail = false, share } = (req.body ?? {}) as {
      leadId: string;
      password?: string;
      sendByEmail?: boolean;
      share?: string;
    };
    const channel = parse(service.shareChannelSchema, share);
    if (share !== undefined && (!channel || password !== undefined)) {
      res.status(400).json({ error: "VALIDATION_ERROR", message: "Choose how to share the login details, without a new password." });
      return;
    }
    if (typeof leadId !== "string" || !leadId || (!channel && (typeof password !== "string" || !password))) {
      res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "leadId and password are required",
      });
      return;
    }
    if (!channel && !passwordSchema.safeParse(password).success) {
      res.status(400).json({
        error: "VALIDATION_ERROR",
        message: `Choose a stronger password. ${PASSWORD_HINT}`,
      });
      return;
    }
    if (typeof sendByEmail !== "boolean") {
      res.status(400).json({ error: "VALIDATION_ERROR", message: "sendByEmail must be a boolean." });
      return;
    }
    try {
      if (channel) {
        const login = await service.shareTemporaryPassword(leadId, channel, meta(req), userId(req), organizationId(req));
        res.status(200).json({ ok: true, ...login });
        return;
      }
      const result = await service.setPassword(
        leadId,
        password!,
        meta(req),
        userId(req),
        organizationId(req),
        sendByEmail,
      );
      res.status(200).json({ ok: true, message: sendByEmail ? "Login email sent successfully." : "Password set successfully.", loginId: result.loginId });
    } catch (error) {
      const err = error as Error;
      if (err.message === "FORBIDDEN: You are not assigned to this student's lead") {
        res.status(403).json({
          error: "FORBIDDEN",
          message: err.message,
        });
      } else if (err.message === "USER_NOT_FOUND") {
        res.status(404).json({
          error: "USER_NOT_FOUND",
          message: "Student user not found.",
        });
      } else if (err.message === "TEMPORARY_PASSWORD_UNAVAILABLE") {
        res.status(409).json({
          error: "TEMPORARY_PASSWORD_UNAVAILABLE",
          message: "There is no saved temporary password for this student. The assigned counsellor or your Organization Admin can set a new one.",
        });
      } else if (err.message === "STUDENT_ACCOUNT_CONFLICT") {
        res.status(409).json({
          error: "STUDENT_ACCOUNT_CONFLICT",
          message: "This student email belongs to another account and cannot be linked.",
        });
      } else {
        res.status(500).json({
          error: "INTERNAL_ERROR",
          message: err.message || "Failed to set password",
        });
      }
    }
  },
);
authRouter.post("/change-password", limiter, requireAuth, async (req, res) => {
  const currentPassword = req.body?.currentPassword;
  const passwordResult = passwordSchema.safeParse(req.body?.newPassword);
  if (typeof currentPassword !== "string" || !currentPassword || !passwordResult.success) {
    res.status(400).json({ error: "VALIDATION_ERROR", message: "Enter your current password and a valid new password." });
    return;
  }
  try {
    await service.changeOwnPassword(
      userId(req),
      organizationId(req),
      currentPassword,
      passwordResult.data,
      meta(req),
    );
    res.status(200).json({ ok: true, message: "Password changed successfully." });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_PASSWORD") {
      res.status(401).json({ error: "INVALID_PASSWORD", message: "Current password is incorrect." });
      return;
    }
    if (error instanceof Error && error.message === "FORBIDDEN") {
      const message = (req as AuthRequest).workspaceType === "INTERNAL"
        ? "Only your Organization Admin can change your password. Please ask them for a new one."
        : "Only students can change their password here.";
      res.status(403).json({ error: "FORBIDDEN", message });
      return;
    }
    throw error;
  }
});
// ttsign in
authRouter.post("/invite", withTenant("users:manage"), async (req, res) => {
  const input = parse(inviteSchema, req.body);
  if (
    !input ||
    (input.role &&
      !assignableRolesForWorkspace(
        (req as AuthRequest).workspaceType,
      ).includes(input.role))
  ) {
    res
      .status(400)
      .json({
        error: "VALIDATION_ERROR",
        message: "Please provide a valid employee email and role.",
      });
    return;
  }
  try {
    const invited = await service.invite(
      organizationId(req),
      input.email,
      input.role,
      {
        ...meta(req),
        actorUserId: userId(req),
      },
      input.customRoleId,
    );
    res
      .status(202)
      .json({
        ok: true,
        userId: invited.userId,
        message: "Invitation sent successfully.",
      });
  } catch (error) {
    if (error instanceof Error && error.message === "INVITATIONS_NOT_USED") {
      res.status(403).json({
        error: "FORBIDDEN",
        message: "Invitations are not used in this workspace. Use Add Employee in Org Hub & Roles > Employees.",
      });
      return;
    }
    if (
      error instanceof Error &&
      ["EMAIL_IN_USE", "USER_EXISTS"].includes(error.message)
    ) {
      res
        .status(409)
        .json({
          error: error.message,
          message:
            error.message === "EMAIL_IN_USE"
              ? "This email address is already associated with another organization."
              : "This employee already exists in the organization.",
        });
      return;
    }
    throw error;
  }
});
authRouter.get("/me", withTenant(), async (req, res) => {
  const account = await tenantPrisma.user.findFirst({
    where: { id: userId(req) },
    select: {
      id: true,
      customRoleId: true,
      email: true,
      name: true,
      role: true,
      organization: { select: { id: true, name: true, slug: true } },
    },
  });
  if (!account) {
    res
      .status(401)
      .json({
        error: "UNAUTHORIZED",
        message: "You are not authorized to access this resource.",
      });
    return;
  }
  const customRole = account.customRoleId
    ? await tenantPrisma.customRole.findFirst({
        where: { id: account.customRoleId, active: true },
        select: {
          id: true,
          name: true,
          code: true,
          grants: { select: { permission: true, scope: true } },
        },
      })
    : null;
  const grants = await Promise.all(filterPermissionsForWorkspace((req as AuthRequest).workspaceType, CRM_PERMISSIONS.map((permission) => ({ permission, scope: "ALL" as const }))).map(async ({ permission }) => ({
    permission,
    scope: await getUserEffectivePermissionScope(
      tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
      account.organization.id,
      account.id,
      permission,
    ),
  })));
  res.json(addWorkspaceType({
    user: {
      ...account,
      customRole: customRole
        ? { id: customRole.id, name: customRole.name, code: customRole.code }
        : null,
    },
    permissions: Object.fromEntries(
      grants.filter((grant) => grant.scope !== "NONE").map((grant) => [grant.permission, grant.scope]),
    ),
    message: "Account profile and permissions retrieved successfully.",
  }, (req as AuthRequest).workspaceType));
});
authRouter.post("/mfa/setup", withTenant("security:mfa"), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const result = await service.startMfa(userId(req));
    res.json({
      secret: result.secret,
      qrCode: await QRCode.toDataURL(result.uri),
      message: "MFA setup initiated successfully.",
    });
  } catch (error) {
    if (error instanceof Error && error.message === "MFA_ALREADY_ENABLED") {
      res
        .status(409)
        .json({
          error: "MFA_ALREADY_ENABLED",
          message: "MFA is already enabled for this account.",
        });
      return;
    }
    throw error;
  }
});
authRouter.post("/mfa/confirm", limiter, withTenant("security:mfa"), async (req, res) => {
  const input = parse(mfaCodeSchema, req.body);
  if (!input) {
    res
      .status(400)
      .json({
        error: "VALIDATION_ERROR",
        message: "Please provide a valid MFA code.",
      });
    return;
  }
  try {
    res.json({
      recoveryCodes: await service.confirmMfa(userId(req), input.code),
      message: "MFA enabled successfully. Store your recovery codes securely.",
    });
  } catch {
    res
      .status(400)
      .json({
        error: "INVALID_MFA_CODE",
        message: "The MFA code is invalid. Please try again.",
      });
  }
});
authRouter.post("/mfa/disable", limiter, withTenant("security:mfa"), async (req, res) => {
  const input = parse(mfaDisableSchema, req.body);
  if (!input) {
    res
      .status(400)
      .json({
        error: "VALIDATION_ERROR",
        message: "Please provide a valid password and MFA code.",
      });
    return;
  }
  try {
    await service.disableMfa(userId(req), input.password, input.code);
    clearSessionCookies(res);
    res.status(200).json({ ok: true, message: "MFA disabled successfully." });
  } catch {
    res
      .status(400)
      .json({
        error: "INVALID_MFA_PROOF",
        message: "The password or MFA code is invalid.",
      });
  }
});
authRouter.get("/mfa", withTenant("security:mfa"), async (req, res) =>
  res.json({
    ...(await service.mfaStatus(userId(req))),
    message: "MFA status retrieved successfully.",
  }),
);
authRouter.get("/sessions", withTenant("security:sessions"), async (req, res) => {
  const rows = await prisma.refreshToken.findMany({
    where: { userId: userId(req) },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const sessions = new Map<
    string,
    {
      id: string;
      signedInAt: Date;
      lastUsedAt: Date;
      userAgent: string | null;
      ipAddress: string | null;
      revoked: boolean;
    }
  >();
  for (const row of rows) {
    const current = sessions.get(row.familyId);
    if (current) {
      current.signedInAt =
        row.createdAt < current.signedInAt ? row.createdAt : current.signedInAt;
      current.revoked = current.revoked && Boolean(row.revokedAt);
    } else
      sessions.set(row.familyId, {
        id: row.familyId,
        signedInAt: row.createdAt,
        lastUsedAt: row.createdAt,
        userAgent: row.userAgent,
        ipAddress: row.ipAddress,
        revoked: Boolean(row.revokedAt),
      });
  }
  sendListResponse(
    res,
    [...sessions.values()].map((session) => ({
      ...session,
      current: session.id === (req as AuthRequest).auth!.sessionId,
    })),
    "sessions",
  );
});
authRouter.delete("/sessions", withTenant("security:sessions"), async (req, res) => {
  await service.revokeAllSessions(userId(req));
  clearSessionCookies(res);
  res.json({ ok: true, message: "All sessions revoked successfully." });
});
authRouter.delete("/sessions/:familyId", withTenant("security:sessions"), async (req, res) => {
  const familyId = String(req.params.familyId);
  const current = familyId === (req as AuthRequest).auth!.sessionId;
  await service.revokeSession(userId(req), familyId);
  if (current) clearSessionCookies(res);
  res.json({
    ok: true,
    signedOut: current,
    message: "Session revoked successfully.",
  });
});

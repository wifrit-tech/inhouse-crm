import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { loginSchema, emailSchema } from "@crm/shared";
import {
  clearPlatformSessionCookies,
  PLATFORM_REFRESH_COOKIE,
  setPlatformSessionCookies,
} from "../../lib/cookies.js";
import {
  requirePlatformAuth,
  type PlatformAuthRequest,
} from "../../middleware/require-platform-auth.js";
import { sendResponse } from "../../lib/response.js";
import * as service from "./service.js";
import { sendListResponse } from "../../lib/response.js";

export const platformRouter = Router();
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
const organizationSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .min(2)
    .max(80),
  adminName: z.string().trim().min(2).max(160),
  adminEmail: emailSchema,
  workspaceType: z.enum(["SAAS", "INTERNAL"]).optional(),
});
const statusSchema = z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) });
export const workspaceTypeSchema = z.object({
  workspaceType: z.enum(["SAAS", "INTERNAL"]),
});
const isInternalWorkspaceUniqueViolation = (error: unknown) => {
  const value = error as {
    code?: unknown;
    meta?: { target?: unknown };
    message?: unknown;
  };
  const target = value.meta?.target;
  const targetText = Array.isArray(target)
    ? target.join(" ")
    : String(target ?? "");
  return (
    value.code === "P2002" &&
    /single_internal_workspace|workspaceType/i.test(
      `${targetText} ${String(value.message ?? "")}`,
    )
  );
};
const meta = (req: import("express").Request) => ({
  ipAddress: req.ip,
  userAgent: req.get("user-agent")?.slice(0, 500),
});
const platformActionAuth = (req: import("express").Request) => ({
  ...(req as PlatformAuthRequest).platformAuth!,
  ...meta(req),
});

platformRouter.post(
  "/auth/login",
  limiter,
  accountLimiter,
  async (req, res) => {
    const input = loginSchema.safeParse(req.body);
    if (!input.success)
      return res
        .status(400)
        .json({
          error: "VALIDATION_ERROR",
          message: "Please provide a valid email address and password.",
        });
    try {
      const session = await service.login(
        input.data.email,
        input.data.password,
        meta(req),
      );
      setPlatformSessionCookies(res, session.accessToken, session.refreshToken);
      return sendResponse(res, 200, "Platform admin logged in successfully.", {
        tokenType: "platform_admin",
        expiresAt: session.expiresAt,
        user: session.user,
      });
    } catch {
      return res
        .status(401)
        .json({
          error: "INVALID_CREDENTIALS",
          message:
            "Invalid email or password. Please check your credentials and try again.",
        });
    }
  },
);
platformRouter.post("/auth/logout", async (req, res) => {
  await service.logout(
    req.cookies?.[PLATFORM_REFRESH_COOKIE] as string | undefined,
  );
  clearPlatformSessionCookies(res);
  res.json({ ok: true, message: "Platform Admin logout successful." });
});
platformRouter.post("/auth/refresh", refreshLimiter, async (req, res) => {
  try {
    const session = await service.rotate(
      req.cookies?.[PLATFORM_REFRESH_COOKIE] as string | undefined,
      meta(req),
    );
    setPlatformSessionCookies(res, session.accessToken, session.refreshToken);
    return res.json({
      ok: true,
      message: "Platform Admin session refreshed successfully.",
    });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_REFRESH_TOKEN") {
      clearPlatformSessionCookies(res);
      return res
        .status(401)
        .json({
          error: "INVALID_SESSION",
          message:
            "Your authentication session has expired. Please log in again.",
        });
    }
    throw error;
  }
});
platformRouter.get("/organizations", requirePlatformAuth, async (req, res) =>
  sendListResponse(
    res,
    await service.listOrganizations(platformActionAuth(req)),
    "organizations",
  ),
);
platformRouter.post(
  "/organizations",
  requirePlatformAuth,
  async (req, res, next) => {
    const input = organizationSchema.safeParse(req.body);
    if (!input.success)
      return res
        .status(400)
        .json({
          error: "VALIDATION_ERROR",
          message:
            "Please provide valid organization and administrator details.",
          issues: input.error.issues,
        });
    try {
      return res
        .status(201)
        .json({
          ...(await service.provisionOrganization(
            input.data,
            platformActionAuth(req),
          )),
          message: "Organization created successfully.",
        });
    } catch (error) {
      if (error instanceof Error && ["EMAIL_IN_USE"].includes(error.message))
        return res
          .status(409)
          .json({
            error: error.message,
            message: "This administrator email is already in use.",
          });
      if (
        error instanceof Error &&
        error.message === "INTERNAL_WORKSPACE_EXISTS"
      )
        return res
          .status(409)
          .json({
            error: error.message,
            message: "An INTERNAL workspace already exists.",
          });
      if (isInternalWorkspaceUniqueViolation(error))
        return res
          .status(409)
          .json({
            error: "INTERNAL_WORKSPACE_EXISTS",
            message: "An INTERNAL workspace already exists.",
          });
      if (error instanceof Error && error.message.includes("Unique constraint"))
        return res
          .status(409)
          .json({
            error: "ORGANIZATION_EXISTS",
            message: "An organization with this slug already exists.",
          });
      return next(error);
    }
  },
);
platformRouter.patch(
  "/organizations/:id/workspace-type",
  requirePlatformAuth,
  async (req, res, next) => {
    const input = workspaceTypeSchema.safeParse(req.body);
    if (!input.success)
      return res
        .status(400)
        .json({
          error: "VALIDATION_ERROR",
          message: "Please provide a valid workspace type.",
        });
    try {
      return res.json({
        item: await service.setOrganizationWorkspaceType(
          String(req.params.id),
          input.data.workspaceType,
          platformActionAuth(req),
        ),
        message: "Organization workspace type updated successfully.",
      });
    } catch (error) {
      if (error instanceof Error && error.message === "ORGANIZATION_NOT_FOUND")
        return res
          .status(404)
          .json({ error: "NOT_FOUND", message: "Organization not found." });
      if (
        error instanceof Error &&
        error.message === "INTERNAL_WORKSPACE_EXISTS"
      )
        return res
          .status(409)
          .json({
            error: "INTERNAL_WORKSPACE_EXISTS",
            message: "An INTERNAL workspace already exists.",
          });
      if (isInternalWorkspaceUniqueViolation(error))
        return res
          .status(409)
          .json({
            error: "INTERNAL_WORKSPACE_EXISTS",
            message: "An INTERNAL workspace already exists.",
          });
      return next(error);
    }
  },
);

platformRouter.patch(
  "/organizations/:id/status",
  requirePlatformAuth,
  async (req, res, next) => {
    const input = statusSchema.safeParse(req.body);
    if (!input.success)
      return res
        .status(400)
        .json({
          error: "VALIDATION_ERROR",
          message: "Please provide a valid organization status.",
        });
    try {
      return res.json({
        item: await service.setOrganizationStatus(
          String(req.params.id),
          input.data.status,
          platformActionAuth(req),
        ),
        message: "Organization status updated successfully.",
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("Record to update not found")
      )
        return res
          .status(404)
          .json({ error: "NOT_FOUND", message: "Organization not found." });
      return next(error);
    }
  },
);

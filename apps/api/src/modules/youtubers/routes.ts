import { Router, type Request, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendStoredFile } from "../student/stored-file.js";
import { parseSingleFile } from "../student/upload.js";
import * as profile from "./profile-service.js";
import {
  youTuberCreateSchema,
  youTuberListSchema,
  youTuberPasswordSchema,
  youTuberProfileSchema,
  youTuberStatusSchema,
} from "./schema.js";
import * as service from "./service.js";
import { youTuberStudentDetail } from "./student-detail.js";

const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
const actor = (req: Request) => (req as AuthRequest).auth!;
const meta = (req: Request) => ({ actorUserId: actor(req).userId, ipAddress: req.ip, userAgent: req.get("user-agent") });

const parse = <T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message: string; path: PropertyKey[] }> } } }, value: unknown): T => {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ApiError(
    400,
    "VALIDATION_ERROR",
    parsed.error.issues[0]?.message ?? "Check the details and try again.",
    parsed.error.issues.map(({ message, path }) => ({ field: path.map(String).join("."), message })),
  );
};

/** YouTubers belong to INTERNAL workspaces, like the other internal roles. */
const internalOnly: RequestHandler = (req, _res, next) =>
  next((req as AuthRequest).workspaceType === "INTERNAL" ? undefined : new ApiError(403, "FORBIDDEN", "YouTubers are not available in this workspace."));

/** Staff side. It needs the same permission as inviting an employee. */
export const youTuberRouter = Router();

youTuberRouter.get("/states", withTenant("users:manage"), internalOnly, asyncRoute(async (req, res) => {
  sendResponse(res, 200, "States retrieved.", await service.listYouTuberStates(actor(req).organizationId));
}));
youTuberRouter.get("/", withTenant("users:manage"), internalOnly, asyncRoute(async (req, res) => {
  const { items, pagination } = await service.listYouTubers(actor(req).organizationId, parse(youTuberListSchema, req.query));
  sendResponse(res, 200, "YouTubers retrieved.", items, pagination);
}));
youTuberRouter.post("/", withTenant("users:manage"), internalOnly, asyncRoute(async (req, res) => {
  const created = await service.createYouTuber(actor(req), parse(youTuberCreateSchema, req.body), meta(req));
  sendResponse(res, 201, "YouTuber created and invitation sent.", created);
}));
youTuberRouter.post("/:youTuberId/resend-invite", withTenant("users:manage"), internalOnly, asyncRoute(async (req, res) => {
  await service.resendYouTuberInvite(actor(req), String(req.params.youTuberId), meta(req));
  sendResponse(res, 200, "Invitation sent again.", null);
}));
youTuberRouter.patch("/:youTuberId/status", withTenant("users:manage"), internalOnly, asyncRoute(async (req, res) => {
  const { active } = parse(youTuberStatusSchema, req.body);
  sendResponse(res, 200, "YouTuber updated.", await service.setYouTuberActive(actor(req), String(req.params.youTuberId), active));
}));

/** The YouTuber's own portal. The service accepts only an active YouTuber login. */
export const youTuberPortalRouter = Router();

youTuberPortalRouter.get("/me/dashboard", withTenant(), internalOnly, asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Dashboard retrieved.", await service.youTuberDashboard(actor(req)));
}));

youTuberPortalRouter.get("/me/students", withTenant(), internalOnly, asyncRoute(async (req, res) => {
  const { items, pagination } = await service.listOwnStudents(actor(req), parse(youTuberListSchema, req.query));
  sendResponse(res, 200, "Students retrieved.", items, pagination);
}));
youTuberPortalRouter.get("/me/students/:leadId", withTenant(), internalOnly, asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Student retrieved.", await youTuberStudentDetail(actor(req), String(req.params.leadId)));
}));

/** Limits password guesses and uploads from an open session. */
const settingsLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  keyGenerator: (req) => actor(req).userId,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => next(new ApiError(429, "RATE_LIMITED", "Too many changes. Please wait 15 minutes and try again.")),
});

youTuberPortalRouter.get("/me/profile", withTenant(), internalOnly, asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Profile retrieved.", await profile.getOwnProfile(actor(req)));
}));
youTuberPortalRouter.patch("/me/profile", withTenant(), internalOnly, settingsLimiter, asyncRoute(async (req, res) => {
  await profile.updateOwnProfile(actor(req), parse(youTuberProfileSchema, req.body));
  sendResponse(res, 200, "Profile updated.", null);
}));
youTuberPortalRouter.post("/me/password", withTenant(), internalOnly, settingsLimiter, asyncRoute(async (req, res) => {
  await profile.changeOwnPassword(actor(req), parse(youTuberPasswordSchema, req.body));
  sendResponse(res, 200, "Password changed.", null);
}));
youTuberPortalRouter.get("/me/photo", withTenant(), internalOnly, asyncRoute(async (req, res) => {
  await sendStoredFile(res, await profile.getOwnPhotoKey(actor(req)));
}));
youTuberPortalRouter.put("/me/photo", withTenant(), internalOnly, settingsLimiter, asyncRoute(async (req, res) => {
  const { file } = await parseSingleFile(req, { maxBytes: profile.MAX_PHOTO_BYTES });
  await profile.setOwnPhoto(actor(req), file);
  sendResponse(res, 200, "Photo updated.", null);
}));
youTuberPortalRouter.delete("/me/photo", withTenant(), internalOnly, settingsLimiter, asyncRoute(async (req, res) => {
  await profile.setOwnPhoto(actor(req), null);
  sendResponse(res, 200, "Photo removed.", null);
}));

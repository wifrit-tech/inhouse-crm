import { Router, type Request } from "express";
import type { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { asyncRoute } from "../admissions/route-support.js";
import {
  discardDraft, draftSchema, layoutPageSchema, layoutVersionSchema, listLayouts, publishLayout, resetLayout, saveDraft, type LayoutActor,
} from "./service.js";
import { LAYOUT_PERMISSIONS } from "./view.js";

/**
 * Settings > Layouts, in INTERNAL workspaces. The permission modules refuse other workspaces. Each list sends its published
 * layout itself, so these routes are only for the people who manage layouts.
 */
export const layoutRouter = Router();

/** A layout is for the whole organization, so a permission for own or team records opens nothing here. */
const actorOf = (req: Request): LayoutActor => {
  if (req.recordScope !== "ALL") throw new ApiError(403, "FORBIDDEN", "You need this permission for the whole organization to manage layouts.");
  const { organizationId, userId } = (req as AuthRequest).auth!;
  return { organizationId, userId, ipAddress: req.ip, userAgent: req.get("user-agent")?.slice(0, 500) };
};
const pageOf = (req: Request) => {
  const parsed = layoutPageSchema.safeParse(req.params.page);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "This page does not exist.");
  return parsed.data;
};
const bodyOf = <T extends z.ZodType>(schema: T, req: Request): z.output<T> => {
  const parsed = schema.safeParse(req.body);
  if (parsed.success) return parsed.data;
  throw new ApiError(400, "VALIDATION_ERROR", "This change could not be read. Refresh the page and try again.",
    parsed.error.issues.map((issue) => ({ field: issue.path.map(String).join(".") || "body", message: issue.message })));
};

layoutRouter.get("/", withTenant(LAYOUT_PERMISSIONS), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Layouts retrieved.", await listLayouts(actorOf(req).organizationId));
}));

layoutRouter.put("/:page/draft", withTenant("layouts:edit"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Draft saved. Only people who manage layouts can see it.", await saveDraft(actorOf(req), pageOf(req), bodyOf(draftSchema, req)));
}));

layoutRouter.post("/:page/draft/discard", withTenant("layouts:edit"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Draft discarded.", await discardDraft(actorOf(req), pageOf(req), bodyOf(layoutVersionSchema, req).version));
}));

layoutRouter.post("/:page/publish", withTenant("layouts:publish"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Layout published for everybody.", await publishLayout(actorOf(req), pageOf(req), bodyOf(layoutVersionSchema, req).version));
}));

layoutRouter.post("/:page/reset", withTenant("layouts:publish"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "The page shows its original columns again.", await resetLayout(actorOf(req), pageOf(req), bodyOf(layoutVersionSchema, req).version));
}));

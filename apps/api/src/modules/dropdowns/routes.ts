import { Router, type Request } from "express";
import type { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { asyncRoute } from "../admissions/route-support.js";
import {
  addOption, addOptionSchema, deleteOption, dropdownKeySchema, listDropdowns, optionStatusSchema, renameOption, renameOptionSchema,
  reorderOptions, reorderSchema, setOptionActive, type DropdownActor,
} from "./service.js";

/** The options of the dropdowns in INTERNAL workspaces. The permission modules refuse other workspaces. */
export const dropdownRouter = Router();

/** Options belong to the whole organization, so a permission for own or team records opens nothing here. */
const actorOf = (req: Request): DropdownActor => {
  if (req.recordScope !== "ALL") throw new ApiError(403, "FORBIDDEN", "You need this permission for the whole organization to manage dropdowns.");
  const { organizationId, userId } = (req as AuthRequest).auth!;
  return { organizationId, userId, ipAddress: req.ip, userAgent: req.get("user-agent")?.slice(0, 500) };
};
const keyOf = (req: Request) => {
  const parsed = dropdownKeySchema.safeParse(req.params.key);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "This dropdown does not exist.");
  return parsed.data;
};
const bodyOf = <T extends z.ZodType>(schema: T, req: Request): z.output<T> => {
  const parsed = schema.safeParse(req.body);
  if (parsed.success) return parsed.data;
  throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Please check the details and try again.",
    parsed.error.issues.map((issue) => ({ field: issue.path.map(String).join(".") || "body", message: issue.message })));
};

dropdownRouter.get("/", withTenant("dropdowns:view"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Dropdowns retrieved.", await listDropdowns(actorOf(req).organizationId));
}));

dropdownRouter.post("/:key/options", withTenant("dropdowns:add"), asyncRoute(async (req, res) => {
  sendResponse(res, 201, "Option added.", await addOption(actorOf(req), keyOf(req), bodyOf(addOptionSchema, req)));
}));

dropdownRouter.put("/:key/order", withTenant("dropdowns:edit"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Order saved.", await reorderOptions(actorOf(req), keyOf(req), bodyOf(reorderSchema, req).optionIds));
}));

dropdownRouter.patch("/:key/options/:optionId", withTenant("dropdowns:edit"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Option renamed.", await renameOption(actorOf(req), keyOf(req), String(req.params.optionId), bodyOf(renameOptionSchema, req).label));
}));

dropdownRouter.put("/:key/options/:optionId/status", withTenant("dropdowns:edit"), asyncRoute(async (req, res) => {
  const { isActive } = bodyOf(optionStatusSchema, req);
  sendResponse(res, 200, isActive ? "Option switched on." : "Option switched off.", await setOptionActive(actorOf(req), keyOf(req), String(req.params.optionId), isActive));
}));

dropdownRouter.delete("/:key/options/:optionId", withTenant("dropdowns:delete"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Option deleted.", await deleteOption(actorOf(req), keyOf(req), String(req.params.optionId)));
}));

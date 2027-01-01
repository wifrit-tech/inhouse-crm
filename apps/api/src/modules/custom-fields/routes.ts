import { Router, type Request } from "express";
import type { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { asyncRoute } from "../admissions/route-support.js";
import {
  addField, addFieldSchema, changeBuiltInField, changeBuiltInFieldSchema, changeField, changeFieldSchema, deleteField, fieldOrderSchema, formKeySchema, listCustomFieldForms, reorderFields, restoreField, setBuiltInFieldHidden,
  type FieldActor,
} from "./service.js";

/**
 * Settings > Custom Fields, in INTERNAL workspaces. The permission modules refuse other workspaces. Filling in the fields
 * belongs to the lead, application and payment routes and their own permissions.
 */
export const customFieldRouter = Router();

/** The fields belong to the whole organization, so a permission for own or team records opens nothing here. */
const actorOf = (req: Request): FieldActor => {
  if (req.recordScope !== "ALL") throw new ApiError(403, "FORBIDDEN", "You need this permission for the whole organization to manage custom fields.");
  const { organizationId, userId } = (req as AuthRequest).auth!;
  return { organizationId, userId, ipAddress: req.ip, userAgent: req.get("user-agent")?.slice(0, 500) };
};
const formOf = (req: Request) => {
  const parsed = formKeySchema.safeParse(req.params.form);
  if (!parsed.success) throw new ApiError(404, "NOT_FOUND", "This form does not exist.");
  return parsed.data;
};
const bodyOf = <T extends z.ZodType>(schema: T, req: Request): z.output<T> => {
  const parsed = schema.safeParse(req.body);
  if (parsed.success) return parsed.data;
  throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Please check the details and try again.",
    parsed.error.issues.map((issue) => ({ field: issue.path.map(String).join(".") || "body", message: issue.message })));
};

customFieldRouter.get("/", withTenant("custom-fields:view"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Custom fields retrieved.", await listCustomFieldForms(actorOf(req).organizationId));
}));

customFieldRouter.post("/:form/fields", withTenant("custom-fields:add"), asyncRoute(async (req, res) => {
  sendResponse(res, 201, "Field added.", await addField(actorOf(req), formOf(req), bodyOf(addFieldSchema, req)));
}));

customFieldRouter.put("/:form/order", withTenant("custom-fields:edit"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Order saved.", await reorderFields(actorOf(req), formOf(req), bodyOf(fieldOrderSchema, req).fieldIds));
}));

customFieldRouter.patch("/:form/fields/:fieldId", withTenant("custom-fields:edit"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Field saved.", await changeField(actorOf(req), formOf(req), String(req.params.fieldId), bodyOf(changeFieldSchema, req)));
}));

customFieldRouter.delete("/:form/fields/:fieldId", withTenant("custom-fields:delete"), asyncRoute(async (req, res) => {
  const { form, isHidden } = await deleteField(actorOf(req), formOf(req), String(req.params.fieldId));
  sendResponse(res, 200, isHidden ? "Field deleted from the form. Its old values are kept, and you can restore it." : "Field deleted.", form);
}));

/** Undoes a deletion, so it needs the same permission. */
customFieldRouter.post("/:form/fields/:fieldId/restore", withTenant("custom-fields:delete"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Field restored.", await restoreField(actorOf(req), formOf(req), String(req.params.fieldId)));
}));

// The CRM's own fields of the same forms.
customFieldRouter.patch("/:form/built-in/:fieldKey", withTenant("custom-fields:edit"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Field saved.", await changeBuiltInField(actorOf(req), formOf(req), String(req.params.fieldKey), bodyOf(changeBuiltInFieldSchema, req)));
}));

customFieldRouter.delete("/:form/built-in/:fieldKey", withTenant("custom-fields:delete"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Field hidden. Its saved values are kept, and you can restore it.", await setBuiltInFieldHidden(actorOf(req), formOf(req), String(req.params.fieldKey), true));
}));

customFieldRouter.post("/:form/built-in/:fieldKey/restore", withTenant("custom-fields:delete"), asyncRoute(async (req, res) => {
  sendResponse(res, 200, "Field restored.", await setBuiltInFieldHidden(actorOf(req), formOf(req), String(req.params.fieldKey), false));
}));

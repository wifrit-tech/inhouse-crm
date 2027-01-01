import { fieldBindingUpsertSchema, lookupFieldKeySchema } from "@crm/shared";
import { Router, type Request } from "express";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import {
  deleteFieldBinding,
  listFieldBindings,
  upsertFieldBinding,
} from "./field-binding-service.js";
import {
  createLookupValue,
  deactivateLookupValue,
  listLookupValues,
  lookupCreateSchema,
  lookupListQuerySchema,
  lookupUpdateSchema,
  updateLookupValue,
} from "./service.js";

export const lookupRouter = Router();
const org = (req: Request) => (req as AuthRequest).auth!.organizationId;
const isInternal = (req: Request) => (req as AuthRequest).workspaceType === "INTERNAL";
const id = (req: Request) =>
  typeof req.params.id === "string" &&
  req.params.id.length > 0 &&
  req.params.id.length <= 128
    ? req.params.id
    : null;
const audit = (req: Request) => ({
  actorUserId: (req as AuthRequest).auth!.userId,
  ipAddress: req.ip,
  userAgent: req.get("user-agent") ?? undefined,
});
const invalid = (
  req: Request,
  res: import("express").Response,
  issues: Array<{ path: PropertyKey[]; message: string }>,
) =>
  sendError(
    req,
    res,
    400,
    "VALIDATION_ERROR",
    "Please provide valid lookup details.",
    issues.map((issue) => ({
      field: issue.path.map(String).join(".") || "body",
      message: issue.message,
    })),
  );
const fieldKeyParam = (req: Request) => {
  const parsed = lookupFieldKeySchema.safeParse(req.params.fieldKey);
  return parsed.success ? parsed.data : null;
};

lookupRouter.get(
  "/field-bindings",
  withTenant("lookups:read"),
  async (req, res) => {
    const bindings = await listFieldBindings(org(req));
    sendResponse(
      res,
      200,
      "Lookup field bindings retrieved successfully.",
      bindings,
      { count: bindings.length },
    );
  },
);

lookupRouter.put(
  "/field-bindings/:fieldKey",
  withTenant("lookups:manage"),
  async (req, res) => {
    const fieldKey = fieldKeyParam(req);
    if (!fieldKey)
      return invalid(req, res, [
        {
          path: ["fieldKey"],
          message: "Please provide a supported lookup field key.",
        },
      ]);
    const parsed = fieldBindingUpsertSchema.safeParse(req.body);
    if (!parsed.success) return invalid(req, res, parsed.error.issues);
    const result = await upsertFieldBinding(
      org(req),
      fieldKey,
      parsed.data.category,
      audit(req),
    );
    sendResponse(
      res,
      200,
      result.binding
        ? "Lookup field binding saved successfully."
        : "Lookup field binding could not be saved.",
      { ...result.binding, mismatchedCount: result.mismatchedCount },
      { categoryChanged: result.categoryChanged },
    );
  },
);

lookupRouter.delete(
  "/field-bindings/:fieldKey",
  withTenant("lookups:manage"),
  async (req, res) => {
    const fieldKey = fieldKeyParam(req);
    if (!fieldKey)
      return invalid(req, res, [
        {
          path: ["fieldKey"],
          message: "Please provide a supported lookup field key.",
        },
      ]);
    const binding = await deleteFieldBinding(org(req), fieldKey, audit(req));
    if (!binding)
      return sendError(
        req,
        res,
        404,
        "NOT_FOUND",
        "The requested lookup field binding was not found.",
      );
    sendResponse(
      res,
      200,
      "Lookup field binding removed successfully.",
      binding,
    );
  },
);

lookupRouter.get("/", withTenant("lookups:read"), async (req, res) => {
  const parsed = lookupListQuerySchema.safeParse(req.query);
  if (!parsed.success) return invalid(req, res, parsed.error.issues);
  const values = await listLookupValues(org(req), parsed.data);
  sendResponse(res, 200, "Lookup values retrieved successfully.", values, {
    count: values.length,
  });
});

lookupRouter.post("/", withTenant("lookups:manage"), async (req, res) => {
  const parsed = lookupCreateSchema.safeParse(req.body);
  if (!parsed.success) return invalid(req, res, parsed.error.issues);
  const value = await createLookupValue(org(req), parsed.data, audit(req));
  sendResponse(res, 201, "Lookup value created successfully.", value);
});

lookupRouter.patch("/:id", withTenant("lookups:manage"), async (req, res) => {
  const lookupId = id(req);
  if (!lookupId)
    return invalid(req, res, [
      { path: ["id"], message: "Please provide a valid lookup ID." },
    ]);
  const parsed = lookupUpdateSchema.safeParse(req.body);
  if (!parsed.success) return invalid(req, res, parsed.error.issues);
  const value = await updateLookupValue(
    org(req),
    lookupId,
    parsed.data,
    audit(req),
    isInternal(req),
  );
  if (!value)
    return sendError(
      req,
      res,
      404,
      "NOT_FOUND",
      "The requested lookup value was not found.",
    );
  sendResponse(res, 200, "Lookup value updated successfully.", value);
});

lookupRouter.patch(
  "/:id/deactivate",
  withTenant("lookups:manage"),
  async (req, res) => {
    const lookupId = id(req);
    if (!lookupId)
      return invalid(req, res, [
        { path: ["id"], message: "Please provide a valid lookup ID." },
      ]);
    const value = await deactivateLookupValue(org(req), lookupId, audit(req), isInternal(req));
    if (!value)
      return sendError(
        req,
        res,
        404,
        "NOT_FOUND",
        "The requested lookup value was not found.",
      );
    sendResponse(res, 200, "Lookup value deactivated successfully.", value);
  },
);

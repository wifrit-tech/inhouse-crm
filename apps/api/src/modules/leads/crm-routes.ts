import { Router, type Request, type RequestHandler } from "express";
import {
  bulkAssignLeadsSchema,
  bulkUpdateLeadStatusSchema,
  createCrmLeadSchema,
  createLeadFollowUpSchema,
  createLeadReminderSchema,
  customFieldAnswersSchema,
  leadIdParamSchema,
  leadReportExportQuerySchema,
  leadReportQuerySchema,
  listLeadActivitiesQuerySchema,
  listLeadClashAttemptsQuerySchema,
  listLeadClashesQuerySchema,
  listLeadFollowUpsQuerySchema,
  listLeadsQuerySchema,
  leadStatsQuerySchema,
  leadFollowUpActionSchema,
  updateLeadSchema,
} from "@crm/shared";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { withListLayout } from "../layouts/view.js";
import {
  assertMarkLostPermission,
  hasLeadPermission,
  withLeadPermission,
} from "./auth.js";
import { crmLeadImportRouter } from "./import-routes.js";
import * as service from "./service.js";
import { CLASH_VIEW_PERMISSION, listClashLeads, listLeadClashAttempts } from "./clash-service.js";
import { createLeadReminder } from "./reminder-service.js";
import { exportLeadReport } from "./report-export.js";
import { getLeadReport, getLeadReportOptions } from "./report-service.js";
import { getLeadFormOptions } from "./lead-options.js";
import {
  leadErrorHandler,
  LeadApiError,
  sendLeadFailure,
  sendLeadSuccess,
} from "./http.js";

export const crmLeadRouter = Router();

const asyncRoute = (handler: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

const parse = <T>(
  schema: {
    safeParse(
      value: unknown,
    ):
      | { success: true; data: T }
      | {
          success: false;
          error: { issues: Array<{ path: PropertyKey[]; message: string }> };
        };
  },
  value: unknown,
): T => {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new LeadApiError(
    400,
    "VALIDATION_ERROR",
    "Validation failed",
    result.error.issues.map((issue) => ({
      field: issue.path.map(String).join(".") || "request",
      message: issue.message,
    })),
  );
};

/**
 * The lead form of an INTERNAL workspace sends its extra fields beside the lead's own details. In another workspace they
 * stay in the body, where the strict lead schema refuses them.
 */
const splitCustomFields = (req: Request) => {
  const body: unknown = req.body;
  if ((req as AuthRequest).workspaceType !== "INTERNAL" || !body || typeof body !== "object" || Array.isArray(body) || !("customFields" in body))
    return { lead: body, customFields: undefined };
  const { customFields, ...lead } = body as Record<string, unknown>;
  return { lead, customFields: parse(customFieldAnswersSchema, customFields) };
};

const actor = (req: Request) => {
  const auth = (req as AuthRequest).auth!;
  return {
    organizationId: auth.organizationId,
    userId: auth.userId,
    workspaceType: (req as AuthRequest).workspaceType ?? null,
    scope: req.recordScope ?? "NONE",
    ipAddress: req.ip,
    userAgent: req.get("user-agent")?.slice(0, 500),
  } as const;
};

export const leadListResponse = <T>(result: {
  items: T[];
  total: number;
  page: number;
  limit: number;
}) => ({
  success: true,
  message: "Leads fetched successfully",
  data: result.items,
  meta: {
    page: result.page,
    limit: result.limit,
    total: result.total,
    totalPages: Math.ceil(result.total / result.limit),
  },
});

const id = (value: unknown) =>
  parse(leadIdParamSchema, { id: String(value) }).id;

const parseStats = (value: unknown) => {
  const result = leadStatsQuerySchema.safeParse(value);
  if (result.success) return result.data;
  const errors = result.error.issues.map((issue) => ({
    field: issue.path.map(String).join(".") || "request",
    message: issue.message,
  }));
  if (
    result.error.issues.some((issue) =>
      ["dateFrom", "dateTo"].includes(String(issue.path[0])),
    )
  )
    throw new LeadApiError(
      400,
      "INVALID_DATE_RANGE",
      "Date filters must be valid and no more than 366 days apart",
      errors,
    );
  throw new LeadApiError(400, "VALIDATION_ERROR", "Validation failed", errors);
};

const followUpResponse = (
  item: Awaited<ReturnType<typeof service.scheduleLeadFollowUp>>,
) => ({
  id: item.id,
  leadId: item.leadId,
  type: item.type,
  callOutcome: item.callOutcome,
  leadResponse: item.leadResponse,
  outcomeReason: item.outcomeReason,
  notes: item.notes,
  scheduledAt: item.scheduledAt,
  status: item.status,
  isOverdue: item.isOverdue,
  employee: item.employee,
  createdBy: item.createdBy,
  suggestMarkLost: item.suggestMarkLost,
});

// Static endpoints are kept ahead of /:id so they cannot be treated as lead IDs.
crmLeadRouter.get(
  "/stats",
  withLeadPermission("reports:read"),
  asyncRoute(async (req, res) => {
    const result = await service.getLeadStats(actor(req), parseStats(req.query));
    sendLeadSuccess(res, 200, "Lead statistics fetched successfully", result);
  }),
);

/** The options and names of the lead dropdowns. Other workspaces have the built-in lists only. */
crmLeadRouter.get(
  "/form-options",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    const user = actor(req);
    if (user.workspaceType !== "INTERNAL")
      throw new LeadApiError(403, "FORBIDDEN", "You do not have permission to perform this action");
    sendLeadSuccess(res, 200, "Lead options fetched successfully", await getLeadFormOptions(user.organizationId));
  }),
);

/** The Lead Report exists only in INTERNAL workspaces. Leads stay limited to the ones the user may read. */
const assertLeadReport = async (req: Request, ...permissions: string[]) => {
  const user = actor(req);
  const scopes = user.workspaceType === "INTERNAL"
    ? await tenantTransaction(user.organizationId, async (tx) => {
        const found: Array<"ALL" | "TEAM" | "SELF" | "NONE"> = [];
        for (const permission of ["reports:read", ...permissions]) found.push(await service.permissionScope(tx, user, permission));
        return found;
      })
    : [];
  if (!scopes.length || scopes.includes("NONE"))
    throw new LeadApiError(403, "FORBIDDEN", "You do not have permission to perform this action");
  return scopes.slice(1);
};

crmLeadRouter.get(
  "/report",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    await assertLeadReport(req);
    const query = parse(leadReportQuerySchema, req.query);
    sendLeadSuccess(res, 200, "Lead report fetched successfully", await getLeadReport(actor(req), query));
  }),
);

crmLeadRouter.get(
  "/report/options",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    await assertLeadReport(req);
    sendLeadSuccess(res, 200, "Lead report filters fetched successfully", await getLeadReportOptions(actor(req)));
  }),
);

crmLeadRouter.get(
  "/report/export",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    const [exportScope] = await assertLeadReport(req, "leads:export");
    const query = parse(leadReportExportQuerySchema, req.query);
    const file = await exportLeadReport(actor(req), exportScope!, query);
    res
      .set({
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.fileName}"`,
        "Cache-Control": "private, no-store",
      })
      .send(file.body);
  }),
);

crmLeadRouter.get(
  "/dashboard",
  withLeadPermission("reports:read"),
  asyncRoute(async (req, res) => {
    const result = await service.getLeadDashboard(actor(req), parseStats(req.query));
    sendLeadSuccess(res, 200, "Lead dashboard fetched successfully", result);
  }),
);

crmLeadRouter.patch(
  "/bulk/assign",
  withLeadPermission("leads:assign"),
  asyncRoute(async (req, res) => {
    const input = parse(bulkAssignLeadsSchema, req.body);
    const result = await service.bulkAssignLeads(actor(req), input);
    sendLeadSuccess(
      res,
      200,
      `${result.succeeded.length} of ${input.leadIds.length} leads assigned`,
      result,
    );
  }),
);

crmLeadRouter.patch(
  "/bulk/status",
  withLeadPermission("leads:update"),
  asyncRoute(async (req, res) => {
    const input = parse(bulkUpdateLeadStatusSchema, req.body);
    const result = await service.bulkUpdateLeadStatus(actor(req), input);
    sendLeadSuccess(
      res,
      200,
      `${result.succeeded.length} of ${input.leadIds.length} leads updated`,
      result,
    );
  }),
);

crmLeadRouter.post(
  "/",
  withLeadPermission("leads:create"),
  asyncRoute(async (req, res) => {
    const { lead, customFields } = splitCustomFields(req);
    const input = parse(createCrmLeadSchema, lead);
    if (input.status !== "NEW")
      throw new LeadApiError(
        400,
        "VALIDATION_ERROR",
        "New leads must start in NEW status",
        [{ field: "status", message: "New leads must start in NEW status" }],
      );
    const user = actor(req);
    // A new lead from the form always needs its required extra fields, also when an older page does not send them.
    const item = await service.createLead(user, input, user.workspaceType === "INTERNAL" ? (customFields ?? {}) : undefined);
    sendLeadSuccess(res, 201, "Lead created successfully", item);
  }),
);

crmLeadRouter.get(
  "/",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    const user = actor(req);
    // Only INTERNAL workspaces can preview a layout. Elsewhere the strict lead filters refuse the word.
    const { layout: _layout, ...filters } = req.query;
    const query = parse(listLeadsQuerySchema, user.workspaceType === "INTERNAL" ? filters : req.query);
    const result = await service.listLeads(user, query);
    const { rows, meta } = await withListLayout(req, "leads", result.items);
    const response = leadListResponse({ ...result, items: rows });
    res.status(200).json({ ...response, meta: { ...response.meta, ...meta } });
  }),
);

crmLeadRouter.use("/", crmLeadImportRouter);

crmLeadRouter.get(
  "/export",
  withLeadPermission("leads:export"),
  asyncRoute(async (req, res) => {
    const query = parse(listLeadsQuerySchema, req.query);
    const csv = await service.exportLeads(actor(req), query);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="leads.csv"');
    res.send(csv);
  }),
);

crmLeadRouter.get(
  "/assignable-counsellors",
  withLeadPermission("leads:assign"),
  asyncRoute(async (req, res) => {
    const counsellors = await service.listAssignableCounsellors(actor(req));
    sendLeadSuccess(res, 200, "Assignable counsellors fetched successfully", counsellors);
  }),
);

// INTERNAL workspaces only: withLeadPermission refuses this permission everywhere else.
crmLeadRouter.get(
  "/clashes",
  withLeadPermission(CLASH_VIEW_PERMISSION),
  asyncRoute(async (req, res) => {
    const query = parse(listLeadClashesQuerySchema, req.query);
    sendLeadSuccess(res, 200, "Clash leads fetched successfully", await listClashLeads(actor(req), query));
  }),
);

crmLeadRouter.get(
  "/:id/clashes",
  withLeadPermission(CLASH_VIEW_PERMISSION),
  asyncRoute(async (req, res) => {
    const query = parse(listLeadClashAttemptsQuerySchema, req.query);
    const result = await listLeadClashAttempts(actor(req), id(req.params.id), query);
    sendLeadSuccess(res, 200, "Clash history fetched successfully", result);
  }),
);

crmLeadRouter.get(
  "/:id",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    const lead = await service.getLead(actor(req), id(req.params.id));
    sendLeadSuccess(res, 200, "Lead fetched successfully", lead);
  }),
);

crmLeadRouter.patch(
  "/:id/follow-ups/:followUpId",
  withLeadPermission("leads:update"),
  asyncRoute(async (req, res) => {
    const input = parse(leadFollowUpActionSchema, req.body);
    if ((input.action === "RESCHEDULE" && input.scheduledAt.getTime() <= Date.now()) ||
        (input.action === "COMPLETE" && input.nextScheduledAt && input.nextScheduledAt.getTime() <= Date.now()))
      throw new LeadApiError(400, "INVALID_FOLLOW_UP_DATE", "Follow-up date must be in the future", [
        { field: input.action === "RESCHEDULE" ? "scheduledAt" : "nextScheduledAt", message: "Follow-up date must be in the future" },
      ]);
    if (input.action === "COMPLETE" && (input.callOutcome === "LEAD_DECLINE" || input.leadResponse === "NOT_INTERESTED")) {
      const auth = (req as AuthRequest).auth!;
      assertMarkLostPermission(
        await hasLeadPermission(
          auth.organizationId,
          auth.userId,
          "leads:mark-lost",
          (req as AuthRequest).workspaceType,
        ),
      );
    }
    const item = await service.handleLeadFollowUpAction(
      actor(req),
      id(req.params.id),
      id(req.params.followUpId),
      input,
    );
    const messages = { COMPLETE: "Follow-up marked as completed", RESCHEDULE: "Follow-up rescheduled", CANCEL: "Follow-up cancelled" };
    sendLeadSuccess(res, 200, messages[input.action], item);
  }),
);

crmLeadRouter.post(
  "/:id/follow-ups",
  withLeadPermission("leads:update"),
  asyncRoute(async (req, res) => {
    const input = parse(createLeadFollowUpSchema, req.body);
    if (input.scheduledAt.getTime() <= Date.now())
      throw new LeadApiError(400, "INVALID_FOLLOW_UP_DATE", "Follow-up date must be in the future", [
        { field: "scheduledAt", message: "Follow-up date must be in the future" },
      ]);
    if (input.callOutcome === "LEAD_DECLINE") {
      const auth = (req as AuthRequest).auth!;
      assertMarkLostPermission(
        await hasLeadPermission(
          auth.organizationId,
          auth.userId,
          "leads:mark-lost",
          (req as AuthRequest).workspaceType,
        ),
      );
    }
    const item = await service.scheduleLeadFollowUp(
      actor(req),
      id(req.params.id),
      input,
    );
    sendLeadSuccess(res, 201, "Follow-up scheduled successfully", followUpResponse(item));
  }),
);

// INTERNAL workspaces only. Any lead the user may update can have reminders, whatever its status.
crmLeadRouter.post(
  "/:id/reminders",
  withLeadPermission("leads:update"),
  asyncRoute(async (req, res) => {
    const user = actor(req);
    if (user.workspaceType !== "INTERNAL")
      throw new LeadApiError(403, "FORBIDDEN", "You do not have permission to perform this action");
    const input = parse(createLeadReminderSchema, req.body);
    sendLeadSuccess(res, 201, "Reminder saved", await createLeadReminder(user, id(req.params.id), input));
  }),
);

crmLeadRouter.get(
  "/:id/activities",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    const query = parse(listLeadActivitiesQuerySchema, req.query);
    const result = await service.listLeadActivities(actor(req), id(req.params.id), query);
    sendLeadSuccess(res, 200, "Lead activities fetched successfully", result);
  }),
);

crmLeadRouter.patch(
  "/:id",
  withLeadPermission("leads:update"),
  asyncRoute(async (req, res) => {
    const { lead, customFields } = splitCustomFields(req);
    // The lead schema refuses an empty change, but the extra fields alone are a change too.
    const input = customFields && lead && !Object.keys(lead).length ? {} : parse(updateLeadSchema, lead);
    if (input.status === "LOST") {
      const auth = (req as AuthRequest).auth!;
      const lostScope = await hasLeadPermission(
        auth.organizationId,
        auth.userId,
        "leads:mark-lost",
        (req as AuthRequest).workspaceType,
      );
      assertMarkLostPermission(lostScope);
    }
    const item = await service.updateLead(actor(req), id(req.params.id), input, customFields);
    sendLeadSuccess(res, 200, "Lead updated successfully", item);
  }),
);

crmLeadRouter.use((_req, res) =>
  sendLeadFailure(res, 404, {
    success: false,
    message: "Lead route not found",
    code: "NOT_FOUND",
  }),
);
crmLeadRouter.use(leadErrorHandler);

export const crmFollowUpRouter = Router();
crmFollowUpRouter.get(
  "/",
  withLeadPermission("leads:read"),
  asyncRoute(async (req, res) => {
    const query = parse(listLeadFollowUpsQuerySchema, req.query);
    const result = await service.listLeadFollowUps(actor(req), query);
    sendLeadSuccess(
      res,
      200,
      result.items.length ? "Follow-ups fetched successfully" : "No follow-ups found",
      result,
    );
  }),
);
crmFollowUpRouter.use((_req, res) =>
  sendLeadFailure(res, 404, {
    success: false,
    message: "Follow-up route not found",
    code: "NOT_FOUND",
  }),
);
crmFollowUpRouter.use(leadErrorHandler);

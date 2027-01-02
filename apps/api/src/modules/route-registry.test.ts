import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";

process.env.DATABASE_URL ??=
  "postgresql://crm_app:test@127.0.0.1:5432/crm_permissions_test";
process.env.JWT_ACCESS_SECRET ??=
  "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET ??=
  "test-refresh-secret-with-at-least-32-characters";
process.env.JWT_PLATFORM_ACCESS_SECRET ??=
  "test-platform-access-secret-with-at-least-32-characters";
process.env.MFA_CHALLENGE_SECRET ??= "test-mfa-challenge-secret-32-characters";
process.env.MFA_ENCRYPTION_KEY ??= "test-mfa-encryption-secret-32-characters";
process.env.WEB_ORIGIN ??= "http://localhost:3000";
process.env.SMTP_HOST ??= "localhost";
process.env.SMTP_PORT ??= "1025";
process.env.SMTP_SECURE ??= "false";
process.env.SMTP_USER ??= "test@example.test";
process.env.SMTP_PASS ??= "test";
process.env.SMTP_SENDER_EMAIL ??= "test@example.test";
process.env.SMTP_SENDER_NAME ??= "CRM Test";
process.env.INTEGRATION_MOCK_SECRET ??=
  "test-integration-mock-secret-at-least-32";

type RouterLike = { stack?: RouteLayer[] };
type RouteLayer = {
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack?: Array<{ handle: unknown }>;
  };
  handle?: RouterLike;
};

const assertPermissionHandlersUseSharedResolver = (router: RouterLike) => {
  for (const layer of router.stack ?? []) {
    if (layer.route) {
      for (const { handle } of layer.route.stack ?? []) {
        if (!handle || typeof handle !== "function") continue;
        const metadata = handle as {
          permission?: string;
          permissionResolver?: boolean;
        };
        if (metadata.permission)
          assert.equal(
            metadata.permissionResolver,
            true,
            `permission ${metadata.permission} must use shared resolver`,
          );
      }
    } else if (layer.handle?.stack) {
      assertPermissionHandlersUseSharedResolver(layer.handle);
    }
  }
};

const routeRegistry = (router: RouterLike, prefix: string): string[] => {
  const routes: string[] = [];
  for (const layer of router.stack ?? []) {
    if (layer.route) {
      const path = `${prefix}/${layer.route.path}`
        .replace(/\/+/g, "/")
        .replace(/\/$/, "");
      for (const [method, enabled] of Object.entries(layer.route.methods))
        if (enabled) routes.push(`${method.toUpperCase()} ${path || "/"}`);
    } else if (layer.handle?.stack) {
      routes.push(...routeRegistry(layer.handle, prefix));
    }
  }
  return routes.sort();
};

const { crmFollowUpRouter, crmLeadRouter } =
  await import("./leads/crm-routes.js");
const { integrationWebhookRouter } = await import("./integrations/routes.js");
const { authRouter } = await import("./auth/routes.js");
const { employeeDirectoryRouter } = await import("./employees/routes.js");
const { admissionRouter, accountPaymentRouter } =
  await import("./admissions/routes.js");
const { agentRouter } = await import("./agents/routes.js");
const { agentStudentRouter } = await import("./agents/student-routes.js");
const { collegeRouter } = await import("./colleges/routes.js");
const { platformRouter } = await import("./platform/routes.js");
const { rolesRouter } = await import("./roles/routes.js");
const { lookupRouter } = await import("./lookups/routes.js");
const { notificationRouter } = await import("./notifications/routes.js");
const { branchRouter } = await import("./branches/routes.js");
const { batchRouter } = await import("./batches/routes.js");
const { consultancyRouter } = await import("./consultancy/routes.js");
const { documentRouter } = await import("./documents/routes.js");
const { admissionCellRouter } = await import("./admission-cell/routes.js");
const { hardCopyRouter } = await import("./hard-copies/routes.js");
const { documentHandoverRouter } = await import("./document-handovers/routes.js");
const { dropdownRouter } = await import("./dropdowns/routes.js");
const { customFieldRouter } = await import("./custom-fields/routes.js");
const { layoutRouter } = await import("./layouts/routes.js");
const { studentStaffRouter } = await import("./student/staff-routes.js");
const { studentRouter } = await import("./student/routes.js");

test("registered permission middleware is marked as using the shared resolver", () => {
  for (const router of [
    crmFollowUpRouter,
    crmLeadRouter,
    authRouter,
    employeeDirectoryRouter,
    admissionRouter,
    accountPaymentRouter,
    agentRouter,
    agentStudentRouter,
    collegeRouter,
    rolesRouter,
    lookupRouter,
    notificationRouter,
    branchRouter,
    batchRouter,
    consultancyRouter,
    documentRouter,
    admissionCellRouter,
    hardCopyRouter,
    documentHandoverRouter,
    dropdownRouter,
    customFieldRouter,
    layoutRouter,
  ])
    assertPermissionHandlersUseSharedResolver(router as unknown as RouterLike);

  assert.throws(
    () =>
      assertPermissionHandlersUseSharedResolver({
        stack: [
          {
            route: {
              path: "/unprotected",
              methods: { get: true },
              stack: [
                {
                  handle: Object.assign(() => undefined, {
                    permission: "leads:read",
                    permissionResolver: false,
                  }),
                },
              ],
            },
          },
        ],
      }),
    /must use shared resolver/,
  );
});

test("leads routers expose the registered CRM handlers", () => {
  assert.deepEqual(
    routeRegistry(branchRouter as unknown as RouterLike, "/api/organization/branches"),
    ["GET /api/organization/branches", "GET /api/organization/branches/reference-data", "GET /api/organization/branches/:id/team", "POST /api/organization/branches", "PUT /api/organization/branches/:id", "PUT /api/organization/branches/:id/areas", "PUT /api/organization/branches/:id/team"].sort(),
  );
  assert.deepEqual(
    [
      ...routeRegistry(
        crmLeadRouter as unknown as RouterLike,
        "/api/crm/leads",
      ),
      ...routeRegistry(
        crmFollowUpRouter as unknown as RouterLike,
        "/api/crm/follow-ups",
      ),
    ].sort(),
    [
      "POST /api/crm/leads",
      "GET /api/crm/leads",
      "GET /api/crm/leads/stats",
      "GET /api/crm/leads/form-options",
      "GET /api/crm/leads/report",
      "GET /api/crm/leads/report/options",
      "GET /api/crm/leads/report/export",
      "GET /api/crm/leads/dashboard",
      "GET /api/crm/leads/:id",
      "GET /api/crm/leads/clashes",
      "GET /api/crm/leads/:id/clashes",
      "GET /api/crm/leads/export",
      "GET /api/crm/leads/assignable-counsellors",
      "PATCH /api/crm/leads/bulk/assign",
      "PATCH /api/crm/leads/bulk/status",
      "PATCH /api/crm/leads/:id",
      "POST /api/crm/leads/:id/follow-ups",
      "POST /api/crm/leads/:id/reminders",
      "PATCH /api/crm/leads/:id/follow-ups/:followUpId",
      "GET /api/crm/follow-ups",
      "GET /api/crm/leads/:id/activities",
      "POST /api/crm/leads/import",
      "POST /api/crm/leads/import/analyze",
      "POST /api/crm/leads/import/drafts/:jobId/confirm",
      "PUT /api/crm/leads/import/drafts/:jobId/mapping",
      "POST /api/crm/leads/import/drafts/:jobId/preview",
      "GET /api/crm/leads/import/jobs",
      "GET /api/crm/leads/import/jobs/:jobId",
      "GET /api/crm/leads/import/reference-data",
      "POST /api/crm/leads/register-student",
      "POST /api/crm/leads/students/document",
    ].sort(),
  );
});

test("webhook handlers are registered separately from the leads routers", () => {
  assert.deepEqual(
    routeRegistry(
      integrationWebhookRouter as unknown as RouterLike,
      "/api/webhooks",
    ),
    [
      "GET /api/webhooks/meta",
      "GET /api/webhooks/whatsapp",
      "POST /api/webhooks/google-leads",
      "POST /api/webhooks/meta",
      "POST /api/webhooks/mock/lead",
      "POST /api/webhooks/razorpay",
      "POST /api/webhooks/website-leads",
      "POST /api/webhooks/whatsapp",
    ],
  );
});

test("auth, employee, roles, and platform routers expose their API handlers", () => {
  assert.deepEqual(
    routeRegistry(
      agentStudentRouter as unknown as RouterLike,
      "/api/organization/admissions/agent-students",
    ),
    [
      "GET /api/organization/admissions/agent-students/duplicate-review",
      "GET /api/organization/admissions/agent-students",
      "GET /api/organization/admissions/agent-students/import/batches",
      "GET /api/organization/admissions/agent-students/import/batches/:batchId",
      "GET /api/organization/admissions/agent-students/assignees",
      "GET /api/organization/admissions/agent-students/:studentId",
      "PATCH /api/organization/admissions/agent-students/:studentId",
      "POST /api/organization/admissions/agent-students",
      "POST /api/organization/admissions/agent-students/duplicate-review/:reviewId/attach",
      "POST /api/organization/admissions/agent-students/duplicate-review/:reviewId/reject",
      "POST /api/organization/admissions/agent-students/import",
      "POST /api/organization/admissions/agent-students/:studentId/reassign",
    ].sort(),
  );
  assert.deepEqual(
    routeRegistry(authRouter as unknown as RouterLike, "/api/auth"),
    [
      "DELETE /api/auth/sessions",
      "DELETE /api/auth/sessions/:familyId",
      "GET /api/auth/accept-invite/open",
      "GET /api/auth/me",
      "GET /api/auth/mfa",
      "GET /api/auth/reset-password/open",
      "GET /api/auth/sessions",
      "POST /api/auth/accept-invite",
      "POST /api/auth/change-password",
      "POST /api/auth/forgot-password",
      "POST /api/auth/invite",
      "POST /api/auth/login",
      "POST /api/auth/logout",
      "POST /api/auth/mfa/confirm",
      "POST /api/auth/mfa/disable",
      "POST /api/auth/mfa/setup",
      "POST /api/auth/mfa/verify",
      "POST /api/auth/refresh",
      "POST /api/auth/reset-password",
      "POST /api/auth/set-password",
    ].sort(),
  );
  assert.deepEqual(
    routeRegistry(
      employeeDirectoryRouter as unknown as RouterLike,
      "/api/organization/employees",
    ),
    [
      "DELETE /api/organization/employees/:employeeId",
      "GET /api/organization/employees",
      "GET /api/organization/employees/:employeeId/permissions",
      "GET /api/organization/employees/:employeeId/summary",
      "GET /api/organization/employees/admission-assignees",
      "GET /api/organization/employees/manage",
      "GET /api/organization/employees/manage/options",
      "PATCH /api/organization/employees/:employeeId",
      "POST /api/organization/employees",
      "POST /api/organization/employees/:employeeId/login-details",
      "POST /api/organization/employees/:employeeId/password/reveal",
      "PUT /api/organization/employees/:employeeId/password",
      "PUT /api/organization/employees/:employeeId/permissions",
      "PUT /api/organization/employees/:employeeId/status",
    ],
  );
  assert.deepEqual(
    routeRegistry(
      admissionRouter as unknown as RouterLike,
      "/api/organization/admissions",
    ),
    [
      "DELETE /api/organization/admissions/applications/:applicationId/assignment",
      "GET /api/organization/admissions/applications",
      "GET /api/organization/admissions/applications/:applicationId",
      "GET /api/organization/admissions/applications/by-slug/:slug",
      "GET /api/organization/admissions/applications/:applicationId/assignees",
      "GET /api/organization/admissions/applications/:applicationId/assignment-history",
      "GET /api/organization/admissions/applications/:applicationId/documents/:documentId/file",
      "GET /api/organization/admissions/applications/:applicationId/invitation/file",
      "GET /api/organization/admissions/applications/:applicationId/letter/file",
      "GET /api/organization/admissions/applications/:applicationId/visa/file",
      "GET /api/organization/admissions/colleges",
      "GET /api/organization/admissions/colleges/:collegeId/access-history",
      "GET /api/organization/admissions/colleges/:collegeId/applications",
      "GET /api/organization/admissions/me",
      "GET /api/organization/admissions/overview",
      "GET /api/organization/admissions/portal/applications",
      "GET /api/organization/admissions/portal/overview",
      "GET /api/organization/admissions/portal/students/:studentId",
      "GET /api/organization/admissions/students/:studentId/flight-ticket/file",
      "PATCH /api/organization/admissions/applications/:applicationId/custom-fields",
      "PATCH /api/organization/admissions/applications/:applicationId/documents/:documentId/review",
      "PATCH /api/organization/admissions/applications/:applicationId/exam",
      "PATCH /api/organization/admissions/applications/:applicationId/invitation",
      "PATCH /api/organization/admissions/applications/:applicationId/status",
      "PATCH /api/organization/admissions/applications/:applicationId/visa",
      "PATCH /api/organization/admissions/students/:studentId/flight-ticket",
      "POST /api/organization/admissions/applications/:applicationId/assignment",
      "POST /api/organization/admissions/applications/:applicationId/invitation/file",
      "POST /api/organization/admissions/applications/:applicationId/letter",
      "POST /api/organization/admissions/applications/:applicationId/visa/file",
      "POST /api/organization/admissions/applications/:applicationId/withdraw-and-replace",
      "POST /api/organization/admissions/students/:studentId/flight-ticket/file",
    ].sort(),
  );
  assert.deepEqual(
    routeRegistry(
      agentRouter as unknown as RouterLike,
      "/api/organization/admissions/agents",
    ),
    [
      "GET /api/organization/admissions/agents",
      "GET /api/organization/admissions/agents/reference-data",
      "GET /api/organization/admissions/agents/:agentId/students",
      "PATCH /api/organization/admissions/agents/:agentId",
      "PATCH /api/organization/admissions/agents/:agentId/status",
      "POST /api/organization/admissions/agents",
    ].sort(),
  );
  assert.deepEqual(
    routeRegistry(
      accountPaymentRouter as unknown as RouterLike,
      "/api/organization/payments",
    ),
    [
      "GET /api/organization/payments",
      "GET /api/organization/payments/accounts",
      "GET /api/organization/payments/accounts/:accountId/qr",
      "GET /api/organization/payments/attempts",
      "GET /api/organization/payments/counts",
      "GET /api/organization/payments/:paymentId/online-details",
      "GET /api/organization/payments/:paymentId/proof",
      "PATCH /api/organization/payments/:paymentId/verify",
      "PATCH /api/organization/payments/accounts/:accountId",
      "POST /api/organization/payments/accounts",
      "PUT /api/organization/payments/accounts/:accountId/qr",
      "PUT /api/organization/payments/accounts/order",
    ].sort(),
  );
  assert.deepEqual(
    routeRegistry(
      collegeRouter as unknown as RouterLike,
      "/api/organization/colleges",
    ),
    [
      "DELETE /api/organization/colleges/:id/employees/:employeeId",
      "GET /api/organization/colleges",
      "GET /api/organization/colleges/:id",
      "GET /api/organization/colleges/:id/employees",
      "PATCH /api/organization/colleges/:id",
      "PATCH /api/organization/colleges/:id/deactivate",
      "POST /api/organization/colleges",
      "POST /api/organization/colleges/:id/employees/:employeeId",
    ].sort(),
  );
  assert.deepEqual(
    routeRegistry(rolesRouter as unknown as RouterLike, "/api/roles"),
    [
      "DELETE /api/roles/:id",
      "GET /api/roles",
      "PATCH /api/roles/:id",
      "POST /api/roles",
      "PUT /api/roles/:id/grants",
      "PUT /api/roles/:id/users/:userId",
    ].sort(),
  );
  assert.deepEqual(
    routeRegistry(platformRouter as unknown as RouterLike, "/api/platform"),
    [
      "GET /api/platform/organizations",
      "PATCH /api/platform/organizations/:id/status",
      "PATCH /api/platform/organizations/:id/workspace-type",
      "POST /api/platform/auth/login",
      "POST /api/platform/auth/logout",
      "POST /api/platform/auth/refresh",
      "POST /api/platform/organizations",
    ].sort(),
  );
});

test("lookup routers expose lookup values and field binding handlers", () => {
  assert.deepEqual(
    routeRegistry(
      lookupRouter as unknown as RouterLike,
      "/api/organization/lookups",
    ),
    [
      "DELETE /api/organization/lookups/field-bindings/:fieldKey",
      "GET /api/organization/lookups",
      "GET /api/organization/lookups/field-bindings",
      "PATCH /api/organization/lookups/:id",
      "PATCH /api/organization/lookups/:id/deactivate",
      "POST /api/organization/lookups",
      "PUT /api/organization/lookups/field-bindings/:fieldKey",
    ].sort(),
  );
});

test("staff student routes include only the approved payment link actions", () => {
  assert.deepEqual(
    routeRegistry(studentStaffRouter as unknown as RouterLike, "/api/organization/students"),
    [
      "GET /api/organization/students",
      "GET /api/organization/students/:id",
      "GET /api/organization/students/:studentId/documents/:documentId/file",
      "GET /api/organization/students/colleges",
      "GET /api/organization/students/countries",
      "PATCH /api/organization/students/:studentId/documents/:documentId/review",
      "POST /api/organization/students/:studentId/admission-letter",
      "POST /api/organization/students/:studentId/cancel-registration",
      "POST /api/organization/students/:studentId/payment-links",
      "POST /api/organization/students/:studentId/payment-links/:linkId/cancel",
      "POST /api/organization/students/:studentId/payment-links/:linkId/check",
      "POST /api/organization/students/:studentId/restore-registration",
      "POST /api/organization/students/colleges",
      "POST /api/organization/students/countries",
      "PUT /api/organization/students/:studentId/batch",
    ].sort(),
  );
});

test("the Batch module exposes only its approved routes", () => {
  assert.deepEqual(
    routeRegistry(batchRouter as unknown as RouterLike, "/api/organization/batches"),
    [
      "DELETE /api/organization/batches/:batchId",
      "GET /api/organization/batches",
      "GET /api/organization/batches/:batchId/eligible-students",
      "GET /api/organization/batches/:batchId/history",
      "GET /api/organization/batches/export/apply",
      "GET /api/organization/batches/export/assigned",
      "GET /api/organization/batches/export/batches",
      "GET /api/organization/batches/export/final",
      "GET /api/organization/batches/permission-history",
      "GET /api/organization/batches/reference-data",
      "GET /api/organization/batches/students/:studentId/files/:kind",
      "GET /api/organization/batches/students/apply",
      "GET /api/organization/batches/students/assigned",
      "GET /api/organization/batches/students/final",
      "GET /api/organization/batches/summary",
      "POST /api/organization/batches",
      "POST /api/organization/batches/:batchId/students",
      "POST /api/organization/batches/:batchId/students/:studentId/luggage",
      "POST /api/organization/batches/:batchId/students/remove",
      "PUT /api/organization/batches/:batchId",
    ].sort(),
  );
});

test("the Documents module exposes only its approved routes", () => {
  assert.deepEqual(
    routeRegistry(documentRouter as unknown as RouterLike, "/api/organization/documents"),
    [
      "GET /api/organization/documents/export/documents",
      "GET /api/organization/documents/export/students",
      "GET /api/organization/documents/export/verification-1",
      "GET /api/organization/documents/export/verification-2",
      "GET /api/organization/documents/reference-data",
      "GET /api/organization/documents/reports/documents",
      "GET /api/organization/documents/reports/verification/1",
      "GET /api/organization/documents/reports/verification/2",
      "GET /api/organization/documents/students",
      "GET /api/organization/documents/students/:studentId",
      "GET /api/organization/documents/students/:studentId/files/:documentId",
      "GET /api/organization/documents/verification/1",
      "GET /api/organization/documents/verification/1/students/:studentId",
      "GET /api/organization/documents/verification/2",
      "GET /api/organization/documents/verification/2/students/:studentId",
      "PATCH /api/organization/documents/verification/1/:documentId",
      "PATCH /api/organization/documents/verification/2/:documentId",
    ].sort(),
  );
});

test("the Admission Cell exposes only its approved routes", () => {
  assert.deepEqual(
    routeRegistry(admissionCellRouter as unknown as RouterLike, "/api/organization/admission-cell"),
    [
      "GET /api/organization/admission-cell/applications",
      "GET /api/organization/admission-cell/reference-data",
    ].sort(),
  );
});

test("the Hard Copy page exposes only its approved routes", () => {
  assert.deepEqual(
    routeRegistry(hardCopyRouter as unknown as RouterLike, "/api/organization/hard-copies"),
    [
      "GET /api/organization/hard-copies",
      "GET /api/organization/hard-copies/export",
      "GET /api/organization/hard-copies/reference-data",
      "GET /api/organization/hard-copies/students/:studentId",
      "GET /api/organization/hard-copies/stats",
      "GET /api/organization/hard-copies/summary",
      "POST /api/organization/hard-copies/students/:studentId/receive",
      "POST /api/organization/hard-copies/students/:studentId/remove",
    ].sort(),
  );
});

test("Document Handover exposes only its approved routes, none of which changes or deletes a handover", () => {
  assert.deepEqual(
    routeRegistry(documentHandoverRouter as unknown as RouterLike, "/api/organization/document-handovers"),
    [
      "GET /api/organization/document-handovers",
      "GET /api/organization/document-handovers/:handoverId/receipt",
      "GET /api/organization/document-handovers/history",
      "GET /api/organization/document-handovers/reference-data",
      "GET /api/organization/document-handovers/stats",
      "GET /api/organization/document-handovers/students/:studentId",
      "POST /api/organization/document-handovers/students/:studentId",
    ].sort(),
  );
});

test("the dropdown options expose only their approved routes", () => {
  assert.deepEqual(
    routeRegistry(dropdownRouter as unknown as RouterLike, "/api/organization/dropdowns"),
    [
      "DELETE /api/organization/dropdowns/:key/options/:optionId",
      "GET /api/organization/dropdowns",
      "PATCH /api/organization/dropdowns/:key/options/:optionId",
      "POST /api/organization/dropdowns/:key/options",
      "PUT /api/organization/dropdowns/:key/options/:optionId/status",
      "PUT /api/organization/dropdowns/:key/order",
    ],
  );
});

test("the custom fields expose only their approved routes", () => {
  assert.deepEqual(
    routeRegistry(customFieldRouter as unknown as RouterLike, "/api/organization/custom-fields"),
    [
      "DELETE /api/organization/custom-fields/:form/built-in/:fieldKey",
      "DELETE /api/organization/custom-fields/:form/fields/:fieldId",
      "GET /api/organization/custom-fields",
      "PATCH /api/organization/custom-fields/:form/built-in/:fieldKey",
      "PATCH /api/organization/custom-fields/:form/fields/:fieldId",
      "POST /api/organization/custom-fields/:form/built-in/:fieldKey/restore",
      "POST /api/organization/custom-fields/:form/fields",
      "POST /api/organization/custom-fields/:form/fields/:fieldId/restore",
      "PUT /api/organization/custom-fields/:form/order",
    ],
  );
});

test("the layout routes stay together", () => {
  assert.deepEqual(
    routeRegistry(layoutRouter as unknown as RouterLike, "/api/organization/layouts"),
    [
      "GET /api/organization/layouts",
      "POST /api/organization/layouts/:page/draft/discard",
      "POST /api/organization/layouts/:page/publish",
      "POST /api/organization/layouts/:page/reset",
      "PUT /api/organization/layouts/:page/draft",
    ],
  );
});

test("the Consultancy module exposes only its approved routes", () => {
  assert.deepEqual(
    routeRegistry(consultancyRouter as unknown as RouterLike, "/api/organization/consultancy"),
    [
      "GET /api/organization/consultancy/cancelled",
      "GET /api/organization/consultancy/cancelled/summary",
      "GET /api/organization/consultancy/export/cancelled",
      "GET /api/organization/consultancy/export/receivables",
      "GET /api/organization/consultancy/export/students",
      "GET /api/organization/consultancy/ledgers",
      "GET /api/organization/consultancy/receipts",
      "GET /api/organization/consultancy/receipts/:paymentId",
      "GET /api/organization/consultancy/receipts/:paymentId/file",
      "GET /api/organization/consultancy/receipts/summary",
      "GET /api/organization/consultancy/receivables",
      "GET /api/organization/consultancy/receivables/summary",
      "GET /api/organization/consultancy/refunds",
      "GET /api/organization/consultancy/refunds/:refundId/file",
      "GET /api/organization/consultancy/refunds/students/:studentId",
      "GET /api/organization/consultancy/refunds/students/:studentId/payments/:paymentId/file",
      "GET /api/organization/consultancy/refunds/summary",
      "GET /api/organization/consultancy/reference-data",
      "GET /api/organization/consultancy/students",
      "GET /api/organization/consultancy/students/:studentId/fee",
      "GET /api/organization/consultancy/students/:studentId/payment-form",
      "GET /api/organization/consultancy/students/:studentId/payments/:entryId/files/:index",
      "GET /api/organization/consultancy/students/:studentId/photo",
      "GET /api/organization/consultancy/students/:studentId/remarks",
      "GET /api/organization/consultancy/students/:studentId/statement",
      "GET /api/organization/consultancy/students/summary",
      "PATCH /api/organization/consultancy/ledgers/:ledgerId",
      "PATCH /api/organization/consultancy/receipts/:paymentId",
      "PATCH /api/organization/consultancy/students/:studentId/payments/:entryId/cheque",
      "POST /api/organization/consultancy/ledgers",
      "POST /api/organization/consultancy/refunds/:refundId/kept",
      "POST /api/organization/consultancy/refunds/:refundId/paid",
      "POST /api/organization/consultancy/students/:studentId/entries/:entryId/reversal",
      "POST /api/organization/consultancy/students/:studentId/payments",
      "POST /api/organization/consultancy/students/:studentId/remarks",
      "PUT /api/organization/consultancy/refunds/students/:studentId/decision",
      "PUT /api/organization/consultancy/students/:studentId/fee",
    ].sort(),
  );
});

test("students can read their updates and mark them as seen, and nothing else about them", () => {
  const routes = routeRegistry(studentRouter as unknown as RouterLike, "/api/student");
  assert.deepEqual(routes.filter((route) => route.includes("updates")), ["GET /api/student/me/updates", "POST /api/student/me/updates/seen"]);
});

test("a student can check a payment link but not choose, create or cancel one", () => {
  const routes = routeRegistry(studentRouter as unknown as RouterLike, "/api/student");
  assert.deepEqual(routes.filter((route) => route.includes("payment-link")), ["POST /api/student/me/payment-link/check"]);
});

test("a student pays the registration fee without naming an account", () => {
  const routes = routeRegistry(studentRouter as unknown as RouterLike, "/api/student");
  const base = "/api/student/me/registration-payment";
  assert.deepEqual(routes.filter((route) => route.includes("registration-payment")), [
    `GET ${base}`, `GET ${base}/:attemptId/qr`, `POST ${base}`, `POST ${base}/:attemptId/check`, `POST ${base}/:attemptId/fail`, `POST ${base}/:attemptId/proof`, `POST ${base}/:attemptId/retry`,
  ].sort());
});

test("a student reads their own payments and files, and sends a receipt", () => {
  const routes = routeRegistry(studentRouter as unknown as RouterLike, "/api/student");
  const base = "/api/student/me/payments";
  assert.deepEqual(routes.filter((route) => route.includes(base)), [
    `GET ${base}`, `GET ${base}/:id/proof`, `GET ${base}/:paymentId/online-details`, `GET ${base}/consultancy/:entryId/files/:index`, `GET ${base}/refunds/:refundId/proof`, `POST ${base}/proof`,
  ].sort());
});

test("notification handlers expose list and mark-as-read endpoints", () => {
  assert.deepEqual(
    routeRegistry(notificationRouter as unknown as RouterLike, "/api/notifications"),
    ["GET /api/notifications", "PATCH /api/notifications/:notificationId/read"],
  );
});

test("public auth validation and protected route authentication responses", async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/auth", authRouter);
  app.use("/api/roles", rolesRouter);
  app.use("/api/platform", platformRouter);
  app.use("/api/organization/employees", employeeDirectoryRouter);
  app.use("/api/organization/colleges", collegeRouter);
  app.use("/api/organization/branches", branchRouter);
  app.use("/api/organization/lookups", lookupRouter);
  app.use("/api/crm/leads", crmLeadRouter);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    const invalidLogin = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "bad", password: "" }),
    });
    assert.equal(invalidLogin.status, 400);
    assert.equal(
      ((await invalidLogin.json()) as { error: string }).error,
      "VALIDATION_ERROR",
    );

    const genericReset = await fetch(`${base}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "bad" }),
    });
    assert.equal(genericReset.status, 202);

    for (const path of [
      "/api/auth/me",
      "/api/roles",
      "/api/platform/organizations",
      "/api/organization/employees",
      "/api/organization/lookups",
      "/api/organization/lookups/field-bindings",
      "/api/crm/leads",
    ]) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, 401, path);
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

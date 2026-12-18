export type FieldLocation = "body" | "query" | "path" | "header";
export type FieldKind = "text" | "json" | "file" | "boolean" | "number";
export type ApiTestField = {
  name: string;
  label?: string;
  location?: FieldLocation;
  kind?: FieldKind;
  sample?: string;
  secret?: boolean;
  required?: boolean;
};
export type ApiTestOperation = {
  id: string;
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  summary: string;
  fields?: ApiTestField[];
  confirm?: boolean;
  rawJson?: boolean;
};
export type ApiTestSection = { title: string; operations: ApiTestOperation[] };

const op = (
  id: string,
  method: ApiTestOperation["method"],
  path: string,
  summary: string,
  fields: ApiTestField[] = [],
  confirm = false,
  rawJson = false,
): ApiTestOperation => ({
  id,
  method,
  path,
  summary,
  fields,
  confirm,
  rawJson,
});
const q = (name: string, sample = "") => ({
  name,
  location: "query" as const,
  sample,
});
const p = (name: string, sample = "REPLACE_WITH_ID") => ({
  name,
  location: "path" as const,
  sample,
});
const b = (name: string, sample = "", secret = false) => ({
  name,
  location: "body" as const,
  sample,
  secret,
});
const j = (
  name: string,
  sample: unknown,
  location: FieldLocation = "body",
) => ({
  name,
  location,
  kind: "json" as const,
  sample: JSON.stringify(sample, null, 2),
});
const h = (name: string, sample = "", secret = true) => ({
  name,
  location: "header" as const,
  sample,
  secret,
});
const bool = (name: string, sample = "true") => ({
  name,
  location: "body" as const,
  sample,
  kind: "boolean" as const,
});

export const apiTestSections: ApiTestSection[] = [
  {
    title: "Core",
    operations: [
      op("health", "GET", "/api/health", "API health"),
      op("csrf", "GET", "/api/csrf", "CSRF cookie and token"),
      op("openapi", "GET", "/api-docs.json", "Registered API documentation"),
    ],
  },
  {
    title: "Organization authentication",
    operations: [
      op(
        "login",
        "POST",
        "/api/auth/login",
        "Sign in; local account credentials",
        [b("email", "admin@example.test"), b("password", "", true)],
      ),
      op(
        "mfa-verify",
        "POST",
        "/api/auth/mfa/verify",
        "Complete login MFA challenge",
        [b("code")],
      ),
      op(
        "refresh",
        "POST",
        "/api/auth/refresh",
        "Rotate session using refresh cookie",
      ),
      op("logout", "POST", "/api/auth/logout", "End current session"),
      op(
        "accept-invite",
        "POST",
        "/api/auth/accept-invite",
        "Accept invitation; creates an account and session",
        [b("token"), b("password", "", true), b("confirmPassword", "", true)],
        true,
      ),
      op(
        "forgot-password",
        "POST",
        "/api/auth/forgot-password",
        "Request reset email",
        [b("email", "user@example.test")],
        true,
      ),
      op(
        "reset-password",
        "POST",
        "/api/auth/reset-password",
        "Reset password",
        [b("token"), b("password", "", true), b("confirmPassword", "", true)],
        true,
      ),
      op(
        "invite",
        "POST",
        "/api/auth/invite",
        "Invite employee; sends email",
        [
          b("email", "employee@example.test"),
          b("role", "SALES_REPRESENTATIVE"),
          b("customRoleId"),
        ],
        true,
      ),
      op("me", "GET", "/api/auth/me", "Current user and permission scopes"),
      op(
        "mfa-setup",
        "POST",
        "/api/auth/mfa/setup",
        "Start MFA enrollment",
        [],
        true,
      ),
      op(
        "mfa-confirm",
        "POST",
        "/api/auth/mfa/confirm",
        "Confirm MFA enrollment",
        [b("code")],
        true,
      ),
      op(
        "mfa-disable",
        "POST",
        "/api/auth/mfa/disable",
        "Disable MFA",
        [b("password", "", true), b("code")],
        true,
      ),
      op("mfa-status", "GET", "/api/auth/mfa", "MFA status"),
      op("sessions", "GET", "/api/auth/sessions", "Current user's sessions"),
      op(
        "revoke-sessions",
        "DELETE",
        "/api/auth/sessions",
        "Revoke all sessions",
        [],
        true,
      ),
      op(
        "revoke-session",
        "DELETE",
        "/api/auth/sessions/:familyId",
        "Revoke one session",
        [p("familyId")],
        true,
      ),
    ],
  },
  {
    title: "Leads and follow-ups",
    operations: [
      op(
        "lead-create",
        "POST",
        "/api/crm/leads",
        "Create lead",
        [
          b("name", "Sample Lead"),
          b("phone", "+91 98765 43210"),
          b("email", "lead@example.test"),
          b("course", "Mathematics"),
          b("source", "MANUAL"),
          b("purpose", "COURSE_ENQUIRY"),
          b("purposeNote"),
          b("campaign", "api-test"),
          b("branchId"),
          b("ownerId"),
          b("assignedToId"),
          b("status", "NEW"),
        ],
        true,
      ),
      op("lead-list", "GET", "/api/crm/leads", "Search and filter leads", [
        q("page", "1"),
        q("limit", "20"),
        q("search"),
        q("status"),
        q("purpose"),
        q("source"),
        q("campaign"),
        q("branchId"),
        q("assignedToId"),
        q("sortBy", "createdAt"),
        q("sortOrder", "desc"),
      ]),
      op("lead-stats", "GET", "/api/crm/leads/stats", "Lead statistics", [
        q("dateFrom"),
        q("dateTo"),
        q("branchId"),
        q("source"),
        q("campaign"),
      ]),
      op(
        "lead-bulk-assign",
        "PATCH",
        "/api/crm/leads/bulk/assign",
        "Assign leads",
        [
          j("leadIds", ["REPLACE_WITH_LEAD_ID"]),
          b("assignedToId", "REPLACE_WITH_USER_ID"),
          b("reason"),
        ],
        true,
      ),
      op(
        "lead-bulk-status",
        "PATCH",
        "/api/crm/leads/bulk/status",
        "Change lead statuses",
        [j("leadIds", ["REPLACE_WITH_LEAD_ID"]), b("status", "CONTACTED")],
        true,
      ),
      op(
        "lead-update",
        "PATCH",
        "/api/crm/leads/:id",
        "Update lead",
        [
          p("id"),
          b("name"),
          b("phone"),
          b("email"),
          b("course"),
          b("source"),
          b("campaign"),
          b("purpose"),
          b("purposeNote"),
          b("status"),
          b("lostReason"),
        ],
        true,
      ),
      op(
        "followup-create",
        "POST",
        "/api/crm/leads/:id/follow-ups",
        "Schedule follow-up",
        [
          p("id"),
          b("type", "CALL"),
          b("notes"),
          b("scheduledAt", "2026-12-31T15:00:00.000Z"),
        ],
        true,
      ),
      op(
        "followup-action",
        "PATCH",
        "/api/crm/leads/:id/follow-ups/:followUpId",
        "Complete, reschedule, or cancel follow-up",
        [
          p("id"),
          p("followUpId"),
          j("action", { action: "CANCEL", notes: "API test" }),
        ],
        true,
      ),
      op(
        "lead-activities",
        "GET",
        "/api/crm/leads/:id/activities",
        "Lead activity history",
        [p("id"), q("page", "1"), q("limit", "20"), q("type")],
      ),
      op("followup-list", "GET", "/api/crm/follow-ups", "List follow-ups", [
        q("page", "1"),
        q("limit", "20"),
        q("bucket"),
        q("employeeId"),
        q("leadId"),
        q("status"),
        q("type"),
        q("callOutcome"),
        q("from"),
        q("to"),
      ]),
      op(
        "lead-import",
        "POST",
        "/api/crm/leads/import",
        "Upload CSV; queues an import job",
        [
          { name: "file", label: "CSV file", location: "body", kind: "file" },
          { name: "duplicateMode", location: "body", sample: "SKIP" },
          { name: "defaultSource", location: "body", sample: "MANUAL" },
          { name: "defaultAssignedToId", location: "body" },
          { name: "dryRun", location: "body", sample: "true" },
        ],
        true,
      ),
      op(
        "import-jobs",
        "GET",
        "/api/crm/leads/import/jobs",
        "List import jobs",
        [q("page", "1"), q("limit", "20")],
      ),
      op(
        "import-job",
        "GET",
        "/api/crm/leads/import/jobs/:jobId",
        "Get import job status",
        [p("jobId"), q("format")],
      ),
    ],
  },
  {
    title: "Roles and employees",
    operations: [
      op(
        "roles-list",
        "GET",
        "/api/roles",
        "List permissions and custom roles",
      ),
      op(
        "role-create",
        "POST",
        "/api/roles",
        "Create custom role",
        [
          b("name", "API Test Role"),
          b("code", "API_TEST_ROLE"),
          b("description", "Temporary test role"),
        ],
        true,
      ),
      op(
        "role-update",
        "PATCH",
        "/api/roles/:id",
        "Update custom role",
        [p("id"), b("name"), b("code"), b("description"), bool("active")],
        true,
      ),
      op(
        "role-grants",
        "PUT",
        "/api/roles/:id/grants",
        "Replace role grants",
        [p("id"), j("grants", [{ permission: "leads:read", scope: "ALL" }])],
        true,
      ),
      op(
        "role-delete",
        "DELETE",
        "/api/roles/:id",
        "Delete custom role",
        [p("id")],
        true,
      ),
      op(
        "role-assign",
        "PUT",
        "/api/roles/:id/users/:userId",
        "Assign custom role to employee",
        [p("id"), p("userId")],
        true,
      ),
      op(
        "employees",
        "GET",
        "/api/organization/employees",
        "List organization employees",
        [q("page", "1"), q("limit", "20"), q("search"), q("role"), q("status")],
      ),
    ],
  },
  {
    title: "Platform administration",
    operations: [
      op(
        "platform-login",
        "POST",
        "/api/platform/auth/login",
        "Platform admin login",
        [b("email", "platform@example.test"), b("password", "", true)],
      ),
      op(
        "platform-logout",
        "POST",
        "/api/platform/auth/logout",
        "Platform admin logout",
      ),
      op(
        "platform-refresh",
        "POST",
        "/api/platform/auth/refresh",
        "Refresh platform session",
      ),
      op(
        "organizations",
        "GET",
        "/api/platform/organizations",
        "List organizations",
      ),
      op(
        "organization-create",
        "POST",
        "/api/platform/organizations",
        "Provision organization and administrator",
        [
          b("name", "Test Organization"),
          b("slug", "test-organization"),
          b("adminName", "Test Admin"),
          b("adminEmail", "admin@example.test"),
        ],
        true,
      ),
      op(
        "organization-status",
        "PATCH",
        "/api/platform/organizations/:id/status",
        "Change organization status",
        [p("id"), b("status", "SUSPENDED")],
        true,
      ),
    ],
  },
  {
    title: "Webhooks",
    operations: [
      op(
        "meta-handshake",
        "GET",
        "/api/webhooks/meta",
        "Meta verification handshake",
        [
          q("hub.mode", "subscribe"),
          q("hub.verify_token"),
          q("hub.challenge", "test-challenge"),
        ],
      ),
      op(
        "meta-post",
        "POST",
        "/api/webhooks/meta",
        "Meta signed webhook payload",
        [
          j("payload", {
            object: "page",
            entry: [
              {
                changes: [
                  {
                    field: "leadgen",
                    value: { page_id: "PAGE_ID", leadgen_id: "LEAD_ID" },
                  },
                ],
              },
            ],
          }),
          h("X-Hub-Signature-256", "sha256=<signature-of-exact-body>"),
        ],
        true,
        true,
      ),
      op(
        "google-leads",
        "POST",
        "/api/webhooks/google-leads",
        "Google Lead Form webhook",
        [
          b("lead_id", "PROVIDER_LEAD_ID"),
          b("form_id", "FORM_ID"),
          b("campaign_id"),
          b("google_key", "", true),
          j("user_column_data", [
            { column_id: "FULL_NAME", string_value: "Sample Lead" },
            { column_id: "PHONE_NUMBER", string_value: "+91 98765 43210" },
            { column_id: "EMAIL", string_value: "lead@example.test" },
          ]),
        ],
        true,
      ),
      op(
        "whatsapp-handshake",
        "GET",
        "/api/webhooks/whatsapp",
        "WhatsApp verification handshake",
        [
          q("hub.mode", "subscribe"),
          q("hub.verify_token"),
          q("hub.challenge", "test-challenge"),
        ],
      ),
      op(
        "whatsapp-post",
        "POST",
        "/api/webhooks/whatsapp",
        "WhatsApp signed message payload",
        [
          j("payload", {
            object: "whatsapp_business_account",
            entry: [
              {
                changes: [
                  {
                    field: "messages",
                    value: {
                      metadata: { phone_number_id: "PHONE_NUMBER_ID" },
                      messages: [],
                    },
                  },
                ],
              },
            ],
          }),
          h("X-Hub-Signature-256", "sha256=<signature-of-exact-body>"),
        ],
        true,
        true,
      ),
      op(
        "website-leads",
        "POST",
        "/api/webhooks/website-leads",
        "Website lead webhook",
        [
          b("site_id", "SITE_ID"),
          b("external_lead_id", ""),
          b("name", "Sample Lead"),
          b("email", "lead@example.test"),
          b("phone", "+91 98765 43210"),
          b("course", "Mathematics"),
          b("campaign", "api-test"),
          b("message", ""),
          h("X-Webhook-Key", "", true),
        ],
        true,
      ),
      op(
        "mock-lead",
        "POST",
        "/api/webhooks/mock/lead",
        "Development-only signed mock ingestion",
        [
          b("connectionId", "CONNECTION_ID"),
          b("platform", "META"),
          b("externalLeadId", "api-test-lead"),
          b("name", "Sample Lead"),
          b("phone", "+91 98765 43210"),
          b("email", "lead@example.test"),
          b("purpose", "COURSE_ENQUIRY"),
          h("X-Integration-Mock-Token", "", true),
        ],
        true,
      ),
    ],
  },
];

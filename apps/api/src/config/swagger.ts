import { PASSWORD_MIN_LENGTH } from "@crm/shared";
import swaggerJSDoc, { type Options } from "swagger-jsdoc";
import { admissionCellPaths } from "./swagger-admission-cell.js";
import { customFieldPaths, describeLeadCustomFields } from "./swagger-custom-fields.js";
import { describeListLayouts, layoutPaths } from "./swagger-layouts.js";
import { dropdownPaths } from "./swagger-dropdowns.js";
import { batchPaths } from "./swagger-batches.js";
import { consultancyPaths } from "./swagger-consultancy.js";
import { documentPaths } from "./swagger-documents.js";
import { paymentPaths } from "./swagger-payments.js";

type Schema = Record<string, unknown>;
type Responses = Record<string, unknown>;
type OperationInput = {
  description?: string;
  security?: Array<Record<string, string[]>>;
  parameters?: unknown[];
  requestBody?: Schema;
  responses: Responses;
};

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Schema, example?: unknown) => ({
  content: {
    "application/json": {
      schema,
      ...(example === undefined ? {} : { example }),
    },
  },
});
const response = (description: string, schema?: Schema, example?: unknown) => ({
  description,
  ...(schema ? json(schema, example) : {}),
});
const listResponse = (
  description: string,
  schema: Schema,
  emptyExample: unknown,
  withDataExample: unknown,
) => ({
  description,
  content: {
    "application/json": {
      schema,
      examples: {
        empty: { summary: "Empty result", value: emptyExample },
        withData: { summary: "Result with data", value: withDataExample },
      },
    },
  },
});
const requestBody = (schema: Schema, example: unknown) => ({
  required: true,
  content: { "application/json": { schema, example } },
});
const leadStatsParameters = [
  {
    name: "dateFrom",
    in: "query",
    description: "Inclusive creation date/time lower bound (UTC).",
    schema: { type: "string", format: "date-time" },
  },
  {
    name: "dateTo",
    in: "query",
    description:
      "Inclusive creation date/time upper bound (UTC); range may not exceed 366 days.",
    schema: { type: "string", format: "date-time" },
  },
  { name: "branchId", in: "query", schema: { type: "string" } },
  { name: "source", in: "query", schema: ref("LeadSource") },
  { name: "campaign", in: "query", schema: { type: "string", maxLength: 160 } },
];
const error = (description: string, code: string) =>
  response(description, ref("ErrorResponse"), { error: code });
const leadError = (description: string, code: string, message: string) =>
  response(description, ref("LeadErrorResponse"), {
    success: false,
    message,
    code,
  });
const standardErrors = {
  "400": error("Request validation failed.", "VALIDATION_ERROR"),
  "401": error(
    "Authentication is missing, invalid, expired, or revoked.",
    "UNAUTHORIZED",
  ),
  "403": error("CSRF, origin, or permission validation failed.", "FORBIDDEN"),
  "500": error("Unexpected server error.", "INTERNAL_SERVER_ERROR"),
};
const operation = (summary: string, input: OperationInput) => ({
  summary,
  description: input.description,
  ...(input.security ? { security: input.security } : {}),
  ...(input.parameters ? { parameters: input.parameters } : {}),
  ...(input.requestBody ? { requestBody: input.requestBody } : {}),
  responses: { ...input.responses, "500": standardErrors["500"] },
});
const leadOperation = (summary: string, input: OperationInput) => {
  const result = operation(summary, input);
  return {
    ...result,
    responses: {
      ...result.responses,
      "500": leadError(
        "Unexpected Leads API error.",
        "INTERNAL_SERVER_ERROR",
        "Something went wrong. Please try again later",
      ),
    },
  };
};
const csrf = { csrfToken: [] as string[] };
const tenant = (permission?: string) => [{ cookieAuth: [], csrfToken: [] }];
const platform = [{ platformCookieAuth: [], csrfToken: [] }];
const authResponseExample = (
  message: string,
  tokenType: string,
  role: string,
) => ({
  success: true,
  statusCode: 200,
  message,
  data: {
    tokenType,
    expiresAt: "2026-12-01T10:00:00.000Z",
    user: {
      id: "1",
      name: "Admin",
      email: "admin@example.com",
      role,
    },
  },
});
const idParameter = (name: string, description: string) => ({
  name,
  in: "path",
  required: true,
  description,
  schema: { type: "string" },
});

const definition = {
  openapi: "3.1.0",
  info: {
    title: "CRM SaaS API",
    version: "1.0.0",
    description:
      "Cookie-authenticated, multi-tenant CRM API. For curl/Postman, GET /api/csrf, then POST /api/auth/login with X-CSRF-Token and retain returned cookies. Send cookies plus X-CSRF-Token on every POST/PATCH/PUT/DELETE. Tenant routes derive organization context exclusively from the authenticated session.",
  },
  servers: [{ url: "http://localhost:4000", description: "Local development" }],
  tags: [
    { name: "System", description: "Service health and CSRF initialization." },
    {
      name: "Platform Authentication",
      description: "Platform administrator sessions.",
    },
    {
      name: "Organization Management",
      description: "Platform-only organization provisioning and status.",
    },
    {
      name: "Webhooks",
      description:
        "Provider callbacks for Meta, Google lead forms, and WhatsApp.",
    },
    {
      name: "Organization Authentication",
      description: "Tenant user login, invitations, sessions, and MFA.",
    },
    {
      name: "Custom Roles",
      description: "Tenant-scoped custom roles and permission grants.",
    },
    {
      name: "Employees",
      description: "Tenant employee invitations and role assignment.",
    },
    { name: "Leads", description: "Tenant-scoped lead access." },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "crm_access",
        description:
          "HttpOnly tenant access cookie set by POST /api/auth/login.",
      },
      platformCookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "crm_platform_access",
        description:
          "HttpOnly platform access cookie set by POST /api/platform/auth/login.",
      },
      csrfToken: {
        type: "apiKey",
        in: "header",
        name: "X-CSRF-Token",
        description:
          "Required for every POST, PUT, PATCH, and DELETE. Its value must exactly match the crm_csrf cookie.",
      },
    },
    schemas: {
      ErrorResponse: {
        oneOf: [{ $ref: "#/components/schemas/LeadErrorResponse" }],
      },
      LeadErrorResponse: {
        type: "object",
        required: ["success", "message", "code"],
        properties: {
          success: { type: "boolean", const: false },
          message: { type: "string" },
          code: { type: "string" },
          errors: {
            type: "array",
            items: {
              type: "object",
              required: ["field", "message"],
              properties: {
                field: { type: "string" },
                message: { type: "string" },
              },
            },
          },
          existingLeadId: { type: "string" },
        },
      },
      ValidationErrorResponse: {
        allOf: [
          { $ref: "#/components/schemas/LeadErrorResponse" },
          {
            type: "object",
            required: ["errors"],
            properties: { code: { type: "string", const: "VALIDATION_ERROR" } },
          },
        ],
      },
      OkResponse: {
        type: "object",
        required: ["ok"],
        properties: { ok: { type: "boolean", example: true } },
      },
      HealthResponse: {
        type: "object",
        required: ["ok"],
        properties: { ok: { type: "boolean", example: true } },
      },
      CsrfResponse: {
        type: "object",
        required: ["csrfToken"],
        properties: {
          csrfToken: {
            type: "string",
            description: "Token also set in the crm_csrf cookie.",
          },
        },
      },
      LoginRequest: {
        type: "object",
        required: ["email", "password"],
        properties: {
          email: {
            type: "string",
            format: "email",
            maxLength: 254,
            example: "admin@example.test",
          },
          password: {
            type: "string",
            minLength: 1,
            maxLength: 1024,
            format: "password",
          },
        },
      },
      LoginResponse: {
        type: "object",
        required: ["success", "statusCode", "message", "data"],
        properties: {
          success: { type: "boolean", example: true },
          statusCode: { type: "integer", example: 200 },
          message: {
            type: "string",
            example: "Platform admin logged in successfully.",
          },
          data: {
            type: "object",
            required: ["tokenType", "expiresAt", "user"],
            properties: {
              tokenType: {
                type: "string",
                enum: ["platform_admin", "organization_admin", "employee"],
              },
              expiresAt: {
                type: "string",
                format: "date-time",
                example: "2026-12-01T10:00:00.000Z",
              },
              user: {
                type: "object",
                required: ["id", "name", "email", "role"],
                properties: {
                  id: { type: "string", example: "1" },
                  name: { type: "string", example: "Admin" },
                  email: {
                    type: "string",
                    format: "email",
                    example: "admin@example.com",
                  },
                  role: { type: "string", example: "platform_admin" },
                },
              },
            },
          },
        },
      },
      Organization: {
        type: "object",
        required: ["id", "name", "slug", "status", "createdAt", "updatedAt"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          slug: { type: "string", example: "acme-crm" },
          status: { type: "string", enum: ["ACTIVE", "SUSPENDED"] },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      PlatformAdmin: {
        type: "object",
        required: ["id", "email", "name", "status"],
        properties: {
          id: { type: "string" },
          email: { type: "string", format: "email" },
          name: { type: "string" },
          status: { type: "string", enum: ["INVITED", "ACTIVE", "DISABLED"] },
        },
      },
      User: {
        type: "object",
        required: ["id", "email", "name", "role", "status"],
        properties: {
          id: { type: "string" },
          email: { type: "string", format: "email" },
          name: { type: "string" },
          role: {
            type: "string",
            enum: [
              "CRM_ORGANIZATION_ADMIN",
              "SALES_MANAGER",
              "SALES_REPRESENTATIVE",
              "CRM_ANALYST",
              "SUPPORT_AGENT",
            ],
          },
          status: { type: "string", enum: ["INVITED", "ACTIVE", "DISABLED"] },
          customRoleId: { type: ["string", "null"] },
        },
      },
      CustomRole: {
        type: "object",
        required: ["id", "organizationId", "name", "code", "active"],
        properties: {
          id: { type: "string" },
          organizationId: { type: "string" },
          name: { type: "string" },
          code: { type: "string", example: "lead_executive" },
          description: { type: ["string", "null"] },
          active: { type: "boolean" },
          grants: {
            type: "array",
            items: { $ref: "#/components/schemas/PermissionGrant" },
          },
        },
      },
      PermissionGrant: {
        type: "object",
        required: ["permission", "scope"],
        properties: {
          permission: {
            type: "string",
            enum: [
              "leads:read",
              "leads:create",
              "leads:update",
              "leads:assign",
              "leads:import",
              "leads:mark-lost",
              "leads:clash-view",
              "leads:write",
              "contacts:read",
              "contacts:write",
              "companies:read",
              "companies:write",
              "deals:read",
              "deals:write",
              "tasks:read",
              "tasks:write",
              "reports:read",
              "users:manage",
              "roles:manage",
              "audit:read",
            ],
          },
          scope: { type: "string", enum: ["ALL", "TEAM", "SELF", "NONE"] },
        },
      },
      LeadStatus: {
        type: "string",
        enum: [
          "NEW",
          "CONTACTED",
          "QUALIFIED",
          "FOLLOW_UP",
          "INVALID",
          "CONVERTED",
          "LOST",
          "NOT_SURE",
        ],
      },
      LeadSource: {
        type: "string",
        enum: [
          "MANUAL",
          "WEBSITE",
          "ADS",
          "WHATSAPP",
          "META_ADS",
          "REFERRAL",
          "OTHER",
        ],
      },
      Lead: {
        type: "object",
        required: [
          "id",
          "organizationId",
          "ownerId",
          "createdById",
          "name",
          "status",
          "createdAt",
          "updatedAt",
        ],
        properties: {
          id: { type: "string" },
          organizationId: { type: "string" },
          ownerId: { type: "string" },
          assignedToId: { type: ["string", "null"] },
          branchId: { type: ["string", "null"] },
          createdById: { type: "string" },
          name: { type: "string" },
          phone: { type: ["string", "null"] },
          email: { type: ["string", "null"], format: "email" },
          course: { type: ["string", "null"] },
          source: ref("LeadSource"),
          campaign: { type: ["string", "null"] },
          status: ref("LeadStatus"),
          lostReason: { type: ["string", "null"] },
          lostAt: { type: ["string", "null"], format: "date-time" },
          nextFollowUpAt: { type: ["string", "null"], format: "date-time" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      LeadStatsSummaryResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: {
            type: "object",
            required: [
              "total",
              "newToday",
              "newThisWeek",
              "newThisMonth",
              "converted",
              "lost",
              "conversionRate",
              "overdueFollowUps",
              "followUpsDueToday",
            ],
            properties: {
              total: { type: "integer" },
              newToday: { type: "integer" },
              newThisWeek: { type: "integer" },
              newThisMonth: { type: "integer" },
              converted: { type: "integer" },
              lost: { type: "integer" },
              conversionRate: {
                type: "number",
                description: "Percentage from 0 to 100.",
              },
              overdueFollowUps: { type: "integer" },
              followUpsDueToday: { type: "integer" },
            },
          },
        },
      },
      LeadStatsStatusResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: {
            type: "array",
            items: {
              type: "object",
              required: ["status", "count"],
              properties: {
                status: ref("LeadStatus"),
                count: { type: "integer" },
              },
            },
          },
        },
      },
      LeadStatsSourceResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: {
            type: "array",
            items: {
              type: "object",
              required: ["source", "count"],
              properties: {
                source: {
                  anyOf: [
                    ref("LeadSource"),
                    { type: "string", const: "UNSPECIFIED" },
                  ],
                },
                count: { type: "integer" },
              },
            },
          },
        },
      },
      LeadStatsCounsellorResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: {
            type: "array",
            items: {
              type: "object",
              required: [
                "assignedToId",
                "counsellor",
                "assigned",
                "converted",
                "lost",
                "conversionRate",
                "overdueFollowUps",
              ],
              properties: {
                assignedToId: { type: ["string", "null"] },
                counsellor: { anyOf: [ref("LeadActor"), { type: "null" }] },
                assigned: { type: "integer" },
                converted: { type: "integer" },
                lost: { type: "integer" },
                conversionRate: {
                  type: "number",
                  description: "Percentage from 0 to 100.",
                },
                overdueFollowUps: { type: "integer" },
              },
            },
          },
        },
      },
      CreateLeadRequest: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 160 },
          phone: { type: ["string", "null"], maxLength: 32 },
          email: { type: ["string", "null"], format: "email", maxLength: 254 },
          course: { type: ["string", "null"], maxLength: 160 },
          source: ref("LeadSource"),
          campaign: { type: ["string", "null"], maxLength: 160 },
          branchId: { type: "string" },
          ownerId: { type: "string" },
          assignedToId: { type: "string" },
          status: ref("LeadStatus"),
        },
      },
      UpdateLeadRequest: {
        type: "object",
        additionalProperties: false,
        minProperties: 1,
        description:
          "Provide one or more fields to update. The status property accepts NEW, CONTACTED, QUALIFIED, FOLLOW_UP, or CONVERTED. Use the mark-lost endpoint to set LOST.",
        properties: {
          name: { type: "string", minLength: 1, maxLength: 160 },
          phone: { type: ["string", "null"], maxLength: 32 },
          email: { type: ["string", "null"], format: "email", maxLength: 254 },
          course: { type: ["string", "null"], maxLength: 160 },
          source: ref("LeadSource"),
          campaign: { type: ["string", "null"], maxLength: 160 },
          status: {
            type: "string",
            enum: ["NEW", "CONTACTED", "QUALIFIED", "FOLLOW_UP", "CONVERTED"],
          },
          nextFollowUpAt: { type: ["string", "null"], format: "date-time" },
        },
      },
      BulkAssignLeadsRequest: {
        type: "object",
        additionalProperties: false,
        required: ["leadIds", "assignedToId"],
        properties: {
          leadIds: {
            type: "array",
            minItems: 1,
            maxItems: 100,
            uniqueItems: true,
            items: { type: "string", minLength: 1, maxLength: 128 },
          },
          assignedToId: { type: "string", minLength: 1, maxLength: 128 },
          reason: { type: ["string", "null"], maxLength: 500 },
        },
      },
      BulkUpdateLeadStatusRequest: {
        type: "object",
        additionalProperties: false,
        required: ["leadIds", "status"],
        properties: {
          leadIds: {
            type: "array",
            minItems: 1,
            maxItems: 100,
            uniqueItems: true,
            items: { type: "string", minLength: 1, maxLength: 128 },
          },
          status: {
            type: "string",
            enum: ["NEW", "CONTACTED", "QUALIFIED", "FOLLOW_UP", "CONVERTED"],
          },
        },
      },
      BulkLeadActionResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string", example: "3 of 5 leads assigned" },
          data: {
            type: "object",
            required: ["succeeded", "failed"],
            properties: {
              succeeded: { type: "array", items: { type: "string" } },
              failed: {
                type: "array",
                items: {
                  type: "object",
                  required: ["id", "code", "message"],
                  properties: {
                    id: { type: "string" },
                    code: { type: "string" },
                    message: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
      LeadImportUploadRequest: {
        type: "object",
        required: ["file"],
        properties: {
          file: {
            type: "string",
            format: "binary",
            description: "UTF-8 CSV file, maximum 5 MB and 5000 rows.",
          },
          duplicateMode: {
            type: "string",
            enum: ["SKIP", "UPDATE"],
            default: "SKIP",
          },
          defaultAssignedToId: { type: "string" },
          dryRun: { type: "string", enum: ["true", "false"], default: "false" },
        },
      },
      LeadImportJobResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: {
            type: "object",
            properties: {
              id: { type: "string" },
              sourceFileName: { type: "string" },
              status: {
                type: "string",
                enum: [
                  "QUEUED",
                  "PROCESSING",
                  "COMPLETED",
                  "COMPLETED_WITH_ERRORS",
                  "FAILED",
                ],
              },
              totalRows: { type: "integer" },
              created: { type: "integer" },
              updated: { type: "integer" },
              imported: { type: "integer" },
              validated: {
                type: ["integer", "null"],
                description:
                  "Dry-run rows that passed validation; null until the job finishes.",
              },
              skipped: { type: "integer" },
              failed: { type: "integer" },
              createdAt: { type: "string", format: "date-time" },
              startedAt: { type: ["string", "null"], format: "date-time" },
              finishedAt: { type: ["string", "null"], format: "date-time" },
              warnings: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
      LeadImportJobsResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: {
            type: "object",
            required: ["items", "total", "page", "limit"],
            properties: {
              items: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    sourceFileName: { type: "string" },
                    status: { type: "string" },
                    totalRows: { type: "integer" },
                    created: { type: "integer" },
                    updated: { type: "integer" },
                    skipped: { type: "integer" },
                    failed: { type: "integer" },
                    createdAt: { type: "string", format: "date-time" },
                    startedAt: { type: ["string", "null"] },
                    finishedAt: { type: ["string", "null"] },
                    warnings: { type: "array", items: { type: "string" } },
                  },
                },
              },
              total: { type: "integer" },
              page: { type: "integer" },
              limit: { type: "integer" },
            },
          },
        },
      },
      LeadImportErrorsResponse: {
        type: "object",
        required: ["success", "message", "data"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: {
            type: "object",
            properties: {
              items: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    rowNumber: { type: "integer" },
                    status: { type: "string" },
                    values: { type: "object" },
                    field: { type: "string" },
                    code: { type: "string" },
                    message: { type: "string" },
                  },
                },
              },
              total: { type: "integer" },
              page: { type: "integer" },
              limit: { type: "integer" },
            },
          },
        },
      },
      AssignLeadRequest: {
        type: "object",
        additionalProperties: false,
        required: ["assignedToId"],
        properties: {
          assignedToId: { type: "string", minLength: 1, maxLength: 128 },
          reason: { type: ["string", "null"], maxLength: 500 },
        },
      },
      MarkLeadLostRequest: {
        type: "object",
        additionalProperties: false,
        required: ["lostReason"],
        properties: {
          lostReason: { type: "string", minLength: 1, maxLength: 500 },
        },
      },
      CreateLeadNoteRequest: {
        type: "object",
        additionalProperties: false,
        required: ["content"],
        properties: {
          content: {
            type: "string",
            minLength: 1,
            maxLength: 2000,
            example: "Asked for a callback after reviewing the course details.",
          },
        },
      },
      CreateLeadFollowUpRequest: {
        type: "object",
        additionalProperties: false,
        required: ["scheduledAt"],
        properties: {
          scheduledAt: {
            type: "string",
            format: "date-time",
            example: "2026-12-10T12:00:00.000Z",
          },
        },
      },
      CompleteLeadFollowUpRequest: {
        type: "object",
        additionalProperties: false,
        required: ["outcome"],
        properties: {
          outcome: {
            type: "string",
            minLength: 1,
            maxLength: 500,
            example: "Spoke with the lead; requested another call next week.",
          },
        },
      },
      LeadAssignment: {
        type: "object",
        properties: {
          id: { type: "string" },
          leadId: { type: "string" },
          fromEmployeeId: { type: ["string", "null"] },
          toEmployeeId: { type: "string" },
          assignedById: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      LeadNote: {
        type: "object",
        properties: {
          id: { type: "string" },
          leadId: { type: "string" },
          authorId: { type: ["string", "null"] },
          content: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
          author: {
            anyOf: [
              { $ref: "#/components/schemas/LeadActor" },
              { type: "null" },
            ],
          },
        },
      },
      LeadActivity: {
        type: "object",
        properties: {
          id: { type: "string" },
          leadId: { type: "string" },
          actorId: { type: ["string", "null"] },
          type: { type: "string" },
          metadata: { type: ["object", "null"] },
          createdAt: { type: "string", format: "date-time" },
          actor: {
            anyOf: [
              { $ref: "#/components/schemas/LeadActor" },
              { type: "null" },
            ],
          },
        },
      },
      LeadFollowUp: {
        type: "object",
        properties: {
          id: { type: "string" },
          leadId: { type: "string" },
          employeeId: { type: ["string", "null"] },
          createdById: { type: ["string", "null"] },
          scheduledAt: { type: "string", format: "date-time" },
          status: { type: "string" },
          outcome: { type: ["string", "null"] },
          completedAt: { type: ["string", "null"], format: "date-time" },
          isOverdue: { type: "boolean" },
          employee: {
            anyOf: [
              { $ref: "#/components/schemas/LeadActor" },
              { type: "null" },
            ],
          },
          createdBy: {
            anyOf: [
              { $ref: "#/components/schemas/LeadActor" },
              { type: "null" },
            ],
          },
          lead: { $ref: "#/components/schemas/LeadFollowUpLead" },
        },
      },
      LeadActor: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          email: { type: "string", format: "email" },
        },
      },
      LeadFollowUpLead: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          phone: { type: ["string", "null"] },
          status: ref("LeadStatus"),
        },
      },
      PaginatedLeads: {
        type: "object",
        required: ["success", "message", "data", "meta"],
        properties: {
          success: { type: "boolean", const: true },
          message: { type: "string" },
          data: { type: "array", items: ref("Lead") },
          meta: {
            type: "object",
            required: ["page", "limit", "total", "totalPages"],
            properties: {
              page: { type: "integer" },
              limit: { type: "integer", maximum: 100 },
              total: { type: "integer" },
              totalPages: { type: "integer" },
            },
          },
        },
      },
      InvitationRequest: {
        type: "object",
        required: ["email"],
        properties: {
          email: { type: "string", format: "email" },
          role: {
            type: "string",
            enum: [
              "SALES_MANAGER",
              "SALES_REPRESENTATIVE",
              "CRM_ANALYST",
              "SUPPORT_AGENT",
            ],
          },
          customRoleId: { type: "string" },
        },
        description: "Provide exactly one of role or customRoleId.",
      },
      TokenPasswordRequest: {
        type: "object",
        required: ["password"],
        properties: {
          token: {
            type: "string",
            minLength: 32,
            description:
              "Optional after opening the emailed link, which stores it in a cookie.",
          },
          password: {
            type: "string",
            minLength: PASSWORD_MIN_LENGTH,
            maxLength: 72,
            format: "password",
            example: "ExamplePassword!123",
          },
        },
      },
    },
  },
  paths: {
    "/api/organization/employees": {
      get: operation("List organization employees", {
        description:
          "Requires an authenticated CRM_ORGANIZATION_ADMIN or SALES_MANAGER. Lists users, including the caller, from the organization in the authenticated session. Supports pagination, name/email search, role, and account-status filters. Password hashes and authentication tokens are never returned.",
        security: tenant(),
        parameters: [
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
          {
            name: "search",
            in: "query",
            description:
              "Case-insensitive match against employee name or email.",
            schema: { type: "string", minLength: 1, maxLength: 200 },
          },
          {
            name: "role",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "CRM_ORGANIZATION_ADMIN",
                "SALES_MANAGER",
                "SALES_REPRESENTATIVE",
                "CRM_ANALYST",
                "SUPPORT_AGENT",
              ],
            },
          },
          {
            name: "status",
            in: "query",
            schema: { type: "string", enum: ["INVITED", "ACTIVE", "DISABLED"] },
          },
        ],
        responses: {
          "200": response("Employee page retrieved successfully.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              statusCode: { type: "integer", example: 200 },
              message: { type: "string" },
              data: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    name: { type: "string" },
                    email: { type: "string", format: "email" },
                    role: { type: "string" },
                    status: { type: "string" },
                    createdAt: { type: "string", format: "date-time" },
                    updatedAt: { type: "string", format: "date-time" },
                  },
                },
              },
              meta: {
                type: "object",
                properties: {
                  page: { type: "integer" },
                  limit: { type: "integer" },
                  total: { type: "integer" },
                  totalPages: { type: "integer" },
                },
              },
            },
          }),
          "400": error("Employee filters are invalid.", "VALIDATION_ERROR"),
          "401": error("Authentication is required.", "UNAUTHORIZED"),
          "403": error(
            "Only organization admins and sales managers can view employees.",
            "FORBIDDEN",
          ),
          "404": error("Employee directory route was not found.", "NOT_FOUND"),
        },
      }),
    },
    "/api/crm/leads": {
      post: operation("Create a lead", {
        description:
          "Requires leads:create and CSRF. Organization is derived from the authenticated session; owner defaults to the creator. Duplicate IDs are returned only when the existing lead is readable by this caller.",
        security: tenant("leads:create"),
        requestBody: requestBody(ref("CreateLeadRequest"), {
          name: "Alex Example",
          phone: "+919876543210",
          email: "alex@example.test",
          source: "WEBSITE",
        }),
        responses: {
          "201": response("Lead created.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: ref("Lead"),
            },
          }),
          "400": response("Validation failed.", ref("ValidationErrorResponse")),
          "401": error("Authentication required.", "UNAUTHORIZED"),
          "403": error("Permission denied.", "FORBIDDEN"),
          "409": error(
            "Lead already exists with this phone/email",
            "DUPLICATE_LEAD",
          ),
        },
      }),
      get: operation("List leads", {
        description:
          "Requires leads:read. Tenant and SELF/TEAM/ALL record scopes are enforced. Page size is capped at 100.",
        security: tenant("leads:read"),
        parameters: [
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
          {
            name: "search",
            in: "query",
            schema: { type: "string", maxLength: 200 },
          },
          { name: "status", in: "query", schema: ref("LeadStatus") },
          { name: "source", in: "query", schema: ref("LeadSource") },
          { name: "ownerId", in: "query", schema: { type: "string" } },
          { name: "assignedToId", in: "query", schema: { type: "string" } },
          { name: "branchId", in: "query", schema: { type: "string" } },
          {
            name: "sortBy",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "createdAt",
                "updatedAt",
                "name",
                "status",
                "nextFollowUpAt",
              ],
            },
          },
          {
            name: "sortOrder",
            in: "query",
            schema: { type: "string", enum: ["asc", "desc"] },
          },
        ],
        responses: {
          "200": response("Page of leads.", ref("PaginatedLeads")),
          "400": response(
            "Query validation failed.",
            ref("ValidationErrorResponse"),
          ),
          "401": error("Authentication required.", "UNAUTHORIZED"),
          "403": error("Permission denied.", "FORBIDDEN"),
        },
      }),
    },
    "/api/crm/leads/stats/summary": {
      get: leadOperation("Get lead statistics summary", {
        description:
          "Requires leads:read. Results use the caller's existing SELF/TEAM/ALL scope and current organization. Filters apply to lead creation dates, branch, source, and campaign. Date ranges are limited to 366 days; today/week/month and due-today boundaries use UTC.",
        security: tenant("leads:read"),
        parameters: leadStatsParameters,
        responses: {
          "200": response(
            "Lead summary statistics fetched successfully.",
            ref("LeadStatsSummaryResponse"),
            {
              success: true,
              message: "Lead summary statistics fetched successfully",
              data: {
                total: 125,
                newToday: 4,
                newThisWeek: 18,
                newThisMonth: 53,
                converted: 20,
                lost: 7,
                conversionRate: 16,
                overdueFollowUps: 3,
                followUpsDueToday: 8,
              },
            },
          ),
          "400": leadError(
            "Invalid filters or date range.",
            "INVALID_DATE_RANGE",
            "Date filters must be valid and no more than 366 days apart",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied or scope is NONE.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Statistics route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/bulk/assign": {
      patch: leadOperation("Bulk assign leads", {
        description:
          "Requires leads:assign and CSRF. Processes up to 100 unique lead IDs in one organization transaction. Each lead is checked against the caller's record scope and the assignee must be active and allowed by assignment scope. Inaccessible or foreign-organization leads return a generic per-item LEAD_NOT_FOUND failure.",
        security: tenant("leads:assign"),
        requestBody: requestBody(ref("BulkAssignLeadsRequest"), {
          leadIds: ["lead-id-1", "lead-id-2"],
          assignedToId: "employee-id",
          reason: "Territory reassignment",
        }),
        responses: {
          "200": response(
            "Bulk assignment results.",
            ref("BulkLeadActionResponse"),
            {
              success: true,
              message: "1 of 2 leads assigned",
              data: {
                succeeded: ["lead-id-1"],
                failed: [
                  {
                    id: "lead-id-2",
                    code: "LEAD_NOT_FOUND",
                    message: "Lead not found",
                  },
                ],
              },
            },
          ),
          "400": leadError(
            "Payload validation failed; leadIds must contain 1 to 100 unique IDs.",
            "VALIDATION_ERROR",
            "Validation failed",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Bulk assignment route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/bulk/status": {
      patch: leadOperation("Bulk update lead status", {
        description:
          "Requires leads:update and CSRF. Processes up to 100 unique lead IDs in one organization transaction and checks each lead against the caller's record scope. LOST is excluded; use the mark-lost route. CONVERTED is accepted, matching the single-lead status update.",
        security: tenant("leads:update"),
        requestBody: requestBody(ref("BulkUpdateLeadStatusRequest"), {
          leadIds: ["lead-id-1", "lead-id-2"],
          status: "QUALIFIED",
        }),
        responses: {
          "200": response(
            "Bulk status update results.",
            ref("BulkLeadActionResponse"),
            {
              success: true,
              message: "2 of 2 leads updated",
              data: { succeeded: ["lead-id-1", "lead-id-2"], failed: [] },
            },
          ),
          "400": leadError(
            "Payload validation failed; leadIds must contain 1 to 100 unique IDs and status cannot be LOST.",
            "VALIDATION_ERROR",
            "Validation failed",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Bulk status route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/import/template": {
      get: leadOperation("Download lead import CSV template", {
        description:
          "Legacy template operation removed; the frontend serves the import template. CSV accepts optional purpose and purposeNote columns.",
        security: tenant("leads:import"),
        responses: {
          "200": {
            description: "CSV template downloaded.",
            content: {
              "text/csv": {
                schema: { type: "string" },
                example:
                  "name,phone,email,course,source,purpose,purposeNote,campaign,branch,owner,assignedTo,status,nextFollowUpAt\r\nAlex Example,9876543210,alex@example.test,Example Course,WEBSITE,COURSE_ENQUIRY,,Winter Open House,BR01,owner@example.test,counsellor@example.test,NEW,2030-01-01T10:00:00.000Z",
              },
            },
          },
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Import permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Import route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/import/reference-data": {
      get: leadOperation("Download tenant lead import reference data", {
        description:
          "Requires leads:import. Returns active lead sources, states, and branches from the current tenant, filtered by branch access unless the caller has ALL scope.",
        security: tenant("leads:import"),
        responses: {
          "200": {
            description: "Reference data CSV downloaded.",
            content: { "text/csv": { schema: { type: "string" } } },
          },
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Import permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
        },
      }),
    },
    "/api/crm/leads/import": {
      post: leadOperation("Upload leads from CSV", {
        description:
          "Requires leads:import and leads:create; UPDATE duplicate mode also requires leads:update. UTF-8 .csv up to 5 MB and 5000 rows. Headers must match the downloadable template after trimming surrounding and repeated spaces; column order may vary. Reference cells accept a tenant record name or ID. Invalid required values fail their row while valid rows continue; invalid optional typed values are cleared and reported as warnings. Organization always comes from the signed-in session.",
        security: tenant("leads:import"),
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: ref("LeadImportUploadRequest"),
              encoding: {
                file: { contentType: "text/csv, application/vnd.ms-excel" },
              },
              examples: {
                upload: {
                  summary: "Upload CSV with options",
                  value: {
                    file: "leads.csv",
                    duplicateMode: "SKIP",
                    dryRun: "false",
                  },
                },
              },
            },
          },
        },
        responses: {
          "202": response(
            "Import queued. Track progress using the job id.",
            ref("LeadImportJobResponse"),
            {
              success: true,
              message: "Import started. Track progress using the job id",
              data: {
                jobId: "cmjob123",
                status: "QUEUED",
                totalRows: 2,
                warnings: [],
              },
            },
          ),
          "400": leadError(
            "CSV or import options are invalid.",
            "MISSING_REQUIRED_COLUMN",
            "Missing required column: phone",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Import or create permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Import route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
          "409": leadError(
            "An import is already running for this organization.",
            "IMPORT_ALREADY_RUNNING",
            "An import is already running for your organization",
          ),
          "413": leadError(
            "File is larger than 5 MB.",
            "FILE_TOO_LARGE",
            "File is too large (max 5 MB)",
          ),
          "500": leadError(
            "The import could not be queued.",
            "INTERNAL_SERVER_ERROR",
            "Something went wrong. Please try again later",
          ),
        },
      }),
    },
    "/api/crm/leads/import/jobs": {
      get: leadOperation("List lead import jobs", {
        description:
          "Requires leads:import. Jobs are scoped to the current organization. Organization Administrators can see all organization jobs; other users see only jobs they created.",
        security: tenant("leads:import"),
        parameters: [
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
        ],
        responses: {
          "200": response(
            "Import jobs fetched successfully.",
            ref("LeadImportJobsResponse"),
          ),
          "400": leadError(
            "Pagination is invalid.",
            "VALIDATION_ERROR",
            "Pagination is invalid",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Import permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Import route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/import/jobs/{jobId}": {
      get: leadOperation("Get lead import job status", {
        description:
          "Requires leads:import. Cross-organization jobs and jobs created by another non-admin user return IMPORT_JOB_NOT_FOUND.",
        security: tenant("leads:import"),
        parameters: [idParameter("jobId", "Import job ID.")],
        responses: {
          "200": response(
            "Import job fetched successfully.",
            ref("LeadImportJobResponse"),
          ),
          "400": leadError(
            "Import job ID is invalid.",
            "VALIDATION_ERROR",
            "Import job ID is invalid",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Import permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Import job not found.",
            "IMPORT_JOB_NOT_FOUND",
            "Import job not found",
          ),
        },
      }),
    },
    "/api/crm/leads/import/jobs/{jobId}/errors": {
      get: leadOperation("List lead import row errors", {
        description:
          "Requires leads:import. Returns failed and skipped rows with field, stable error code, message, and sanitized row values.",
        security: tenant("leads:import"),
        parameters: [
          idParameter("jobId", "Import job ID."),
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
        ],
        responses: {
          "200": response(
            "Import row errors fetched successfully.",
            ref("LeadImportErrorsResponse"),
          ),
          "400": leadError(
            "Job ID or pagination is invalid.",
            "VALIDATION_ERROR",
            "Validation failed",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Import permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Import job not found.",
            "IMPORT_JOB_NOT_FOUND",
            "Import job not found",
          ),
        },
      }),
    },
    "/api/crm/leads/import/jobs/{jobId}/errors.csv": {
      get: leadOperation("Download lead import errors as CSV", {
        description:
          "Requires leads:import. Downloads failed and skipped rows with the original sanitized columns plus rowNumber, field, code, and error.",
        security: tenant("leads:import"),
        parameters: [idParameter("jobId", "Import job ID.")],
        responses: {
          "200": {
            description: "Import error CSV downloaded.",
            content: { "text/csv": { schema: { type: "string" } } },
          },
          "400": leadError(
            "Import job ID is invalid.",
            "VALIDATION_ERROR",
            "Import job ID is invalid",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Import permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Import job not found.",
            "IMPORT_JOB_NOT_FOUND",
            "Import job not found",
          ),
        },
      }),
    },
    "/api/crm/leads/stats/by-status": {
      get: leadOperation("Get lead counts by status", {
        description:
          "Requires leads:read. Applies the caller's organization, lead scope, and common stats filters. Returns every lifecycle status, including statuses with zero leads.",
        security: tenant("leads:read"),
        parameters: leadStatsParameters,
        responses: {
          "200": response(
            "Lead statistics by status fetched successfully.",
            ref("LeadStatsStatusResponse"),
            {
              success: true,
              message: "Lead statistics by status fetched successfully",
              data: [
                { status: "NEW", count: 42 },
                { status: "CONTACTED", count: 31 },
              ],
            },
          ),
          "400": leadError(
            "Invalid filters or date range.",
            "INVALID_DATE_RANGE",
            "Date filters must be valid and no more than 366 days apart",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied or scope is NONE.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Statistics route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/stats/by-source": {
      get: leadOperation("Get lead counts by source", {
        description:
          "Requires leads:read. Applies the caller's organization, lead scope, and common stats filters. Leads without a source are returned as UNSPECIFIED.",
        security: tenant("leads:read"),
        parameters: leadStatsParameters,
        responses: {
          "200": response(
            "Lead statistics by source fetched successfully.",
            ref("LeadStatsSourceResponse"),
            {
              success: true,
              message: "Lead statistics by source fetched successfully",
              data: [
                { source: "WEBSITE", count: 61 },
                { source: "UNSPECIFIED", count: 4 },
              ],
            },
          ),
          "400": leadError(
            "Invalid filters or date range.",
            "INVALID_DATE_RANGE",
            "Date filters must be valid and no more than 366 days apart",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied or scope is NONE.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Statistics route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/stats/by-counsellor": {
      get: leadOperation("Get lead statistics by counsellor", {
        description:
          "Requires leads:read. Applies the caller's organization and lead scope. SELF scope returns only the caller's own assigned row; TEAM and ALL return all counsellor rows in scope. Overdue follow-ups are grouped by the lead's assigned counsellor.",
        security: tenant("leads:read"),
        parameters: leadStatsParameters,
        responses: {
          "200": response(
            "Lead statistics by counsellor fetched successfully.",
            ref("LeadStatsCounsellorResponse"),
            {
              success: true,
              message: "Lead statistics by counsellor fetched successfully",
              data: [
                {
                  assignedToId: "user-id",
                  counsellor: {
                    id: "user-id",
                    name: "Alex Example",
                    email: "alex@example.test",
                  },
                  assigned: 25,
                  converted: 6,
                  lost: 2,
                  conversionRate: 24,
                  overdueFollowUps: 3,
                },
              ],
            },
          ),
          "400": leadError(
            "Invalid filters or date range.",
            "INVALID_DATE_RANGE",
            "Date filters must be valid and no more than 366 days apart",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied or scope is NONE.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Statistics route was not found.",
            "NOT_FOUND",
            "Lead route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/{id}": {
      get: operation("Get lead details", {
        description:
          "Requires leads:read. Includes assignment history, notes, activities, and follow-ups. Out-of-scope and foreign-tenant IDs return the same 404.",
        security: tenant("leads:read"),
        parameters: [idParameter("id", "Lead ID.")],
        responses: {
          "200": response("Lead and related history.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: {
                allOf: [
                  ref("Lead"),
                  {
                    type: "object",
                    properties: {
                      assignments: {
                        type: "array",
                        items: ref("LeadAssignment"),
                      },
                      notes: { type: "array", items: ref("LeadNote") },
                      activities: { type: "array", items: ref("LeadActivity") },
                      followUps: { type: "array", items: ref("LeadFollowUp") },
                    },
                  },
                ],
              },
            },
          }),
          "401": error("Authentication required.", "UNAUTHORIZED"),
          "403": error("Permission denied.", "FORBIDDEN"),
          "404": error("Lead not found.", "LEAD_NOT_FOUND"),
        },
      }),
      patch: operation("Update lead", {
        description:
          'Requires leads:update and CSRF. Send one or more fields in the JSON body; omitted fields remain unchanged. For example, send { "status": "QUALIFIED" } to change only the lead status. The status field accepts NEW, CONTACTED, QUALIFIED, FOLLOW_UP, or CONVERTED. Set LOST through PATCH /api/crm/leads/{id}/mark-lost with a lostReason. Source accepts MANUAL, WEBSITE, ADS, WHATSAPP, META_ADS, REFERRAL, or OTHER. Only allowlisted business fields can be changed; ownership, tenant, creator, and assignee fields are excluded.',
        security: tenant("leads:update"),
        parameters: [idParameter("id", "Lead ID.")],
        requestBody: requestBody(ref("UpdateLeadRequest"), {
          status: "QUALIFIED",
        }),
        responses: {
          "200": response("Lead updated.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: ref("Lead"),
            },
          }),
          "400": response(
            "Validation or reference validation failed.",
            ref("ValidationErrorResponse"),
          ),
          "401": error("Authentication required.", "UNAUTHORIZED"),
          "403": error("Permission denied.", "FORBIDDEN"),
          "404": error("Lead not found.", "LEAD_NOT_FOUND"),
          "409": error("Duplicate lead.", "DUPLICATE_LEAD"),
        },
      }),
    },
    "/api/crm/leads/{id}/notes": {
      post: leadOperation("Add a lead note", {
        description:
          "Requires leads:update and CSRF. Note content is trimmed, limited to 2000 characters, and immutable after creation. Author and organization come from the authenticated session. The note, activity, and audit entry are written in one tenant transaction.",
        security: tenant("leads:update"),
        parameters: [idParameter("id", "Lead ID.")],
        requestBody: requestBody(ref("CreateLeadNoteRequest"), {
          content: "Asked for a callback after reviewing the course details.",
        }),
        responses: {
          "201": response("Note added successfully.", ref("LeadNote")),
          "400": response(
            "Empty note content returns NOTE_CONTENT_REQUIRED; other schema violations, including content over 2000 characters, return VALIDATION_ERROR.",
            ref("LeadErrorResponse"),
            {
              success: false,
              message: "Note content is required",
              code: "NOTE_CONTENT_REQUIRED",
            },
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Lead not found.",
            "LEAD_NOT_FOUND",
            "Lead not found",
          ),
        },
      }),
      get: leadOperation("List lead notes", {
        description:
          "Requires leads:read. Returns notes newest first with author details and pagination. Out-of-scope and foreign-organization lead IDs return the same 404.",
        security: tenant("leads:read"),
        parameters: [
          idParameter("id", "Lead ID."),
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
        ],
        responses: {
          "200": response("Notes fetched successfully.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: {
                type: "object",
                properties: {
                  items: { type: "array", items: ref("LeadNote") },
                  total: { type: "integer" },
                  page: { type: "integer" },
                  limit: { type: "integer" },
                },
              },
            },
          }),
          "400": leadError(
            "Pagination is invalid.",
            "VALIDATION_ERROR",
            "Validation failed",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Lead not found.",
            "LEAD_NOT_FOUND",
            "Lead not found",
          ),
        },
      }),
    },
    "/api/crm/leads/{id}/activities": {
      get: leadOperation("List lead activities", {
        description:
          "Requires leads:read. Returns the activity timeline newest first, optionally filtered by activity type, with pagination. Follow-up completion is recorded as UPDATED with action FOLLOW_UP_COMPLETED in metadata.",
        security: tenant("leads:read"),
        parameters: [
          idParameter("id", "Lead ID."),
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
          {
            name: "type",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "CREATED",
                "UPDATED",
                "STATUS_CHANGED",
                "ASSIGNED",
                "REASSIGNED",
                "NOTE_ADDED",
                "FOLLOW_UP_SET",
                "MARKED_LOST",
              ],
            },
          },
        ],
        responses: {
          "200": response("Lead activities fetched successfully.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: {
                type: "object",
                properties: {
                  items: { type: "array", items: ref("LeadActivity") },
                  total: { type: "integer" },
                  page: { type: "integer" },
                  limit: { type: "integer" },
                },
              },
            },
          }),
          "400": leadError(
            "Activity filters are invalid.",
            "VALIDATION_ERROR",
            "Validation failed",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Lead not found.",
            "LEAD_NOT_FOUND",
            "Lead not found",
          ),
        },
      }),
    },
    "/api/crm/leads/{id}/follow-ups": {
      post: leadOperation("Schedule a lead follow-up", {
        description:
          "Requires leads:update and CSRF. Assigns the follow-up to the signed-in counsellor. Scheduled time must be in the future. Closed leads cannot receive follow-ups. Lead status is unchanged; nextFollowUpAt is recalculated from all pending follow-ups in the same tenant transaction as the follow-up, activity, and audit writes.",
        security: tenant("leads:update"),
        parameters: [idParameter("id", "Lead ID.")],
        requestBody: requestBody(ref("CreateLeadFollowUpRequest"), {
          scheduledAt: "2026-12-10T12:00:00.000Z",
        }),
        responses: {
          "201": response(
            "Follow-up scheduled successfully.",
            ref("LeadFollowUp"),
          ),
          "400": response(
            "A missing scheduledAt returns VALIDATION_ERROR; an invalid or non-future date returns INVALID_FOLLOW_UP_DATE.",
            ref("LeadErrorResponse"),
            {
              success: false,
              message: "Follow-up date must be in the future",
              code: "INVALID_FOLLOW_UP_DATE",
            },
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Lead not found.",
            "LEAD_NOT_FOUND",
            "Lead not found",
          ),
          "409": leadError(
            "Closed leads cannot receive follow-ups.",
            "LEAD_CLOSED",
            "Cannot schedule a follow-up for a closed lead",
          ),
        },
      }),
    },
    "/api/crm/follow-ups": {
      get: leadOperation("List follow-ups", {
        description:
          "Requires leads:read and applies the caller's existing SELF/TEAM/ALL/NONE lead scope. Bucket boundaries use UTC. Each item includes its lead ID, name, phone, status, and computed isOverdue value.",
        security: tenant("leads:read"),
        parameters: [
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
          },
          {
            name: "bucket",
            in: "query",
            schema: { type: "string", enum: ["today", "overdue", "upcoming"] },
          },
          {
            name: "employeeId",
            in: "query",
            description: "Counsellor employee ID.",
            schema: { type: "string" },
          },
          {
            name: "status",
            in: "query",
            schema: { type: "string", enum: ["PENDING", "COMPLETED"] },
          },
          {
            name: "from",
            in: "query",
            schema: { type: "string", format: "date-time" },
          },
          {
            name: "to",
            in: "query",
            schema: { type: "string", format: "date-time" },
          },
        ],
        responses: {
          "200": response("Follow-ups fetched successfully.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: {
                type: "object",
                properties: {
                  items: { type: "array", items: ref("LeadFollowUp") },
                  total: { type: "integer" },
                  page: { type: "integer" },
                  limit: { type: "integer" },
                },
              },
            },
          }),
          "400": leadError(
            "Follow-up filters are invalid.",
            "VALIDATION_ERROR",
            "Validation failed",
          ),
          "401": leadError(
            "Authentication required.",
            "UNAUTHORIZED",
            "Authentication required",
          ),
          "403": leadError(
            "Permission denied.",
            "FORBIDDEN",
            "You do not have permission to perform this action",
          ),
          "404": leadError(
            "Follow-up route was not found.",
            "NOT_FOUND",
            "Follow-up route not found",
          ),
        },
      }),
    },
    "/api/crm/leads/{id}/assign": {
      patch: operation("Assign or reassign a lead", {
        description:
          "Requires leads:assign and CSRF. The target must be an active employee in this organization; the operation and its history/audit records commit transactionally.",
        security: tenant("leads:assign"),
        parameters: [idParameter("id", "Lead ID.")],
        requestBody: requestBody(ref("AssignLeadRequest"), {
          assignedToId: "user_2",
        }),
        responses: {
          "200": response("Assignment updated.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: ref("Lead"),
            },
          }),
          "400": response(
            "Invalid target or lead is already assigned to that employee.",
            ref("ValidationErrorResponse"),
          ),
          "401": error("Authentication required.", "UNAUTHORIZED"),
          "403": error("Permission denied.", "FORBIDDEN"),
          "404": error(
            "Lead or employee not found in this organization.",
            "NOT_FOUND",
          ),
        },
      }),
    },
    "/api/crm/leads/{id}/mark-lost": {
      patch: operation("Mark a lead as lost", {
        description:
          "Requires leads:mark-lost and CSRF. A reason is required; a lead already marked lost returns 409.",
        security: tenant("leads:mark-lost"),
        parameters: [idParameter("id", "Lead ID.")],
        requestBody: requestBody(ref("MarkLeadLostRequest"), {
          lostReason: "Selected a different provider",
        }),
        responses: {
          "200": response("Lead marked as lost.", {
            type: "object",
            properties: {
              success: { type: "boolean" },
              message: { type: "string" },
              data: ref("Lead"),
            },
          }),
          "400": response(
            "Reason validation failed.",
            ref("ValidationErrorResponse"),
          ),
          "401": error("Authentication required.", "UNAUTHORIZED"),
          "403": error("Permission denied.", "FORBIDDEN"),
          "404": error("Lead not found.", "LEAD_NOT_FOUND"),
          "409": error("Lead is already lost.", "LEAD_ALREADY_LOST"),
        },
      }),
    },
    "/api/health": {
      get: operation("Health check", {
        description: "No authentication or CSRF requirement.",
        responses: {
          "200": response("Service is healthy.", ref("HealthResponse"), {
            ok: true,
          }),
        },
      }),
    },
    "/api/csrf": {
      get: operation("Initialize CSRF protection", {
        description:
          "Sets crm_csrf if absent and returns the matching token. For curl/Postman, send this token as X-CSRF-Token to POST /api/auth/login, retain the returned cookies, and send both cookies and X-CSRF-Token on all later state-changing requests. Response is not cacheable. No authentication is required.",
        responses: {
          "200": response("CSRF token initialized.", ref("CsrfResponse")),
        },
      }),
    },
    "/api/platform/auth/login": {
      post: operation("Platform administrator login", {
        description:
          "Sets HttpOnly crm_platform_access and crm_platform_refresh cookies on success. CSRF is required.",
        security: [csrf],
        requestBody: requestBody(ref("LoginRequest"), {
          email: "platform-admin@example.test",
          password: "ExamplePassword!123",
        }),
        responses: {
          "200": response(
            "Platform admin logged in successfully.",
            ref("LoginResponse"),
            authResponseExample(
              "Platform admin logged in successfully.",
              "platform_admin",
              "platform_admin",
            ),
          ),
          "400": standardErrors["400"],
          "401": error("Credentials are invalid.", "INVALID_CREDENTIALS"),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/platform/auth/refresh": {
      post: operation("Refresh platform session", {
        description:
          "Requires crm_platform_refresh cookie; rotates the refresh token and sets new HttpOnly session cookies. Tokens are not returned in the response body.",
        security: [csrf],
        responses: {
          "200": response("Platform session refreshed.", {
            type: "object",
            required: ["ok", "message"],
            properties: {
              ok: { type: "boolean", example: true },
              message: {
                type: "string",
                example: "Platform Admin session refreshed successfully.",
              },
            },
          }),
          "401": error("Refresh session is invalid.", "INVALID_SESSION"),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/platform/auth/logout": {
      post: operation("Platform administrator logout", {
        description:
          "Revokes the platform refresh-token family when present and clears platform session cookies.",
        security: [csrf],
        responses: {
          "200": response("Platform cookies cleared.", ref("OkResponse")),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/platform/organizations": {
      get: operation("List organizations", {
        description: "Platform administrator authentication is required.",
        security: [{ platformCookieAuth: [] }],
        responses: {
          "200": listResponse(
            "Organizations returned.",
            {
              type: "object",
              properties: {
                success: { type: "boolean" },
                statusCode: { type: "integer" },
                message: { type: "string" },
                data: { type: "array", items: ref("Organization") },
                meta: {
                  type: "object",
                  properties: { count: { type: "integer" } },
                },
              },
            },
            {
              success: true,
              statusCode: 200,
              message: "No organizations found. The data array is empty.",
              data: [],
              meta: { count: 0 },
            },
            {
              success: true,
              statusCode: 200,
              message: "Organizations fetched successfully. Data is available.",
              data: [
                {
                  id: "org_1",
                  name: "Acme CRM",
                  slug: "acme-crm",
                  status: "ACTIVE",
                },
              ],
              meta: { count: 1 },
            },
          ),
          "401": standardErrors["401"],
        },
      }),
      post: operation(
        "Provision organization and invite organization administrator",
        {
          description:
            "Platform administrator authentication and CSRF are required. The invitation token is delivered by email and is never returned by this API.",
          security: platform,
          requestBody: requestBody(
            {
              type: "object",
              required: ["name", "slug", "adminName", "adminEmail"],
              properties: {
                name: { type: "string", example: "Acme CRM" },
                slug: { type: "string", example: "acme-crm" },
                adminName: { type: "string", example: "Acme Admin" },
                adminEmail: {
                  type: "string",
                  format: "email",
                  example: "admin@acme.test",
                },
              },
            },
            {
              name: "Acme CRM",
              slug: "acme-crm",
              adminName: "Acme Admin",
              adminEmail: "admin@acme.test",
            },
          ),
          responses: {
            "201": response(
              "Organization provisioned and administrator invited.",
              {
                type: "object",
                properties: {
                  organization: ref("Organization"),
                  admin: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      email: { type: "string", format: "email" },
                    },
                  },
                },
              },
            ),
            "400": standardErrors["400"],
            "401": standardErrors["401"],
            "403": standardErrors["403"],
            "409": error(
              "Organization slug or administrator email already exists.",
              "ORGANIZATION_EXISTS",
            ),
          },
        },
      ),
    },
    "/api/platform/organizations/{id}/status": {
      patch: operation("Set organization status", {
        description:
          "Platform administrator authentication and CSRF are required. Suspending an organization revokes its active tenant refresh tokens.",
        security: platform,
        parameters: [idParameter("id", "Organization ID.")],
        requestBody: requestBody(
          {
            type: "object",
            required: ["status"],
            properties: {
              status: { type: "string", enum: ["ACTIVE", "SUSPENDED"] },
            },
          },
          { status: "SUSPENDED" },
        ),
        responses: {
          "200": response("Organization updated.", {
            type: "object",
            properties: { item: ref("Organization") },
          }),
          "400": standardErrors["400"],
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "404": error("Organization does not exist.", "NOT_FOUND"),
        },
      }),
    },
    "/api/auth/login": {
      post: operation("Tenant user login", {
        description:
          "Organization administrators and employees use this endpoint. Sets HttpOnly crm_access and crm_refresh cookies on success, or crm_mfa when MFA verification is required. Session tokens are not returned in the response body.",
        security: [csrf],
        requestBody: requestBody(ref("LoginRequest"), {
          email: "admin@acme.test",
          password: "ExamplePassword!123",
        }),
        responses: {
          "200": response(
            "Organization user logged in successfully.",
            ref("LoginResponse"),
            authResponseExample(
              "Organization user logged in successfully.",
              "organization_admin",
              "organization_admin",
            ),
          ),
          "400": standardErrors["400"],
          "401": error("Credentials are invalid.", "INVALID_CREDENTIALS"),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/mfa/verify": {
      post: operation("Complete MFA login", {
        description:
          "Requires the crm_mfa cookie from login and a valid TOTP or recovery code.",
        security: [csrf],
        requestBody: requestBody(
          {
            type: "object",
            required: ["code"],
            properties: { code: { type: "string", example: "123456" } },
          },
          { code: "123456" },
        ),
        responses: {
          "200": response(
            "Organization user logged in successfully.",
            ref("LoginResponse"),
            authResponseExample(
              "Organization user logged in successfully.",
              "organization_admin",
              "organization_admin",
            ),
          ),
          "401": error(
            "MFA challenge or code is invalid.",
            "INVALID_MFA_CHALLENGE",
          ),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/refresh": {
      post: operation("Refresh tenant session", {
        description:
          "Requires crm_refresh; rotates it and sets new HttpOnly tenant session cookies. Tokens are not returned in the response body.",
        security: [csrf],
        responses: {
          "200": response("Tenant session refreshed.", ref("OkResponse")),
          "401": error("Refresh session is invalid.", "INVALID_SESSION"),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/logout": {
      post: operation("Tenant user logout", {
        description:
          "Revokes the current refresh-token family when present and clears tenant session cookies.",
        security: [csrf],
        responses: {
          "200": response("Tenant cookies cleared.", ref("OkResponse")),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/accept-invite/open": {
      get: operation("Open an emailed invitation link", {
        description:
          "Checks the invitation without using it, stores it in a 30-minute HttpOnly cookie, and redirects to the clean Accept Invite page. Bad links redirect with link=invalid.",
        responses: {
          "303": { description: "Redirect to the Accept Invite page." },
        },
      }),
    },
    "/api/auth/reset-password/open": {
      get: operation("Open an emailed password reset link", {
        description:
          "Checks the reset link without using it, stores it in a 30-minute HttpOnly cookie, and redirects to the clean Reset Password page. Bad links redirect with link=invalid.",
        responses: {
          "303": { description: "Redirect to the Reset Password page." },
        },
      }),
    },
    "/api/auth/accept-invite": {
      post: operation("Accept invitation and log in", {
        description:
          "Activates an invited organization administrator or employee, sets the password, creates a session, and sets the tenant session cookies.",
        security: [csrf],
        requestBody: requestBody(ref("TokenPasswordRequest"), {
          token: "invitation-token-from-email",
          password: "ExamplePassword!123",
        }),
        responses: {
          "200": response(
            "Invitation accepted successfully.",
            ref("LoginResponse"),
            authResponseExample(
              "Invitation accepted successfully.",
              "employee",
              "employee",
            ),
          ),
          "400": error(
            "Invitation token or password is invalid.",
            "INVALID_LINK",
          ),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/forgot-password": {
      post: operation("Request password reset", {
        description:
          "Always returns an accepted response to avoid account enumeration. A reset link is emailed only for active users.",
        security: [csrf],
        requestBody: requestBody(
          {
            type: "object",
            required: ["email"],
            properties: { email: { type: "string", format: "email" } },
          },
          { email: "admin@acme.test" },
        ),
        responses: {
          "202": response("Request accepted.", ref("OkResponse")),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/reset-password": {
      post: operation("Reset password", {
        description:
          "Resets an active user's password, revokes tenant sessions, and clears cookies.",
        security: [csrf],
        requestBody: requestBody(ref("TokenPasswordRequest"), {
          token: "password-reset-token-from-email",
          password: "ExamplePassword!123",
        }),
        responses: {
          "200": response("Password reset completed.", ref("OkResponse")),
          "400": error("Reset link or password is invalid.", "INVALID_LINK"),
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/invite": {
      post: operation("Invite employee", {
        description:
          "SAAS workspaces only; INTERNAL workspaces add employees with POST /api/organization/employees. Tenant users:manage permission and CSRF are required. Provide exactly one of role or customRoleId. The raw invitation token is emailed, not returned.",
        security: tenant("users:manage"),
        requestBody: requestBody(ref("InvitationRequest"), {
          email: "employee@acme.test",
          role: "SALES_REPRESENTATIVE",
        }),
        responses: {
          "202": response("Employee invited.", {
            type: "object",
            properties: { ok: { type: "boolean" }, userId: { type: "string" } },
          }),
          "400": standardErrors["400"],
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "409": error("Email already belongs to a user.", "EMAIL_IN_USE"),
        },
      }),
    },
    "/api/auth/me": {
      get: operation("Get current tenant user", {
        description:
          "Tenant authentication required. Returns user identity, organization, and effective permission scopes.",
        security: [{ cookieAuth: [] }],
        responses: {
          "200": response("Current user returned.", {
            type: "object",
            properties: {
              user: ref("User"),
              permissions: {
                type: "object",
                additionalProperties: {
                  type: "string",
                  enum: ["ALL", "TEAM", "SELF", "NONE"],
                },
              },
            },
          }),
          "401": standardErrors["401"],
        },
      }),
    },
    "/api/auth/mfa/setup": {
      post: operation("Start MFA setup", {
        description:
          "Tenant authentication and CSRF required. Returns a secret and QR data URL; response is no-store.",
        security: tenant(),
        responses: {
          "200": response("MFA enrollment started.", {
            type: "object",
            properties: {
              secret: { type: "string" },
              qrCode: { type: "string" },
            },
          }),
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "409": error("MFA is already enabled.", "MFA_ALREADY_ENABLED"),
        },
      }),
    },
    "/api/auth/mfa/confirm": {
      post: operation("Confirm MFA setup", {
        description:
          "Tenant authentication and CSRF required. Returns recovery codes once.",
        security: tenant(),
        requestBody: requestBody(
          {
            type: "object",
            required: ["code"],
            properties: { code: { type: "string", example: "123456" } },
          },
          { code: "123456" },
        ),
        responses: {
          "200": response("MFA enabled.", {
            type: "object",
            properties: {
              recoveryCodes: { type: "array", items: { type: "string" } },
            },
          }),
          "400": error("MFA code is invalid.", "INVALID_MFA_CODE"),
          "401": standardErrors["401"],
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/mfa/disable": {
      post: operation("Disable MFA", {
        description:
          "Tenant authentication and CSRF required. Revokes tenant sessions and clears cookies after successful proof.",
        security: tenant(),
        requestBody: requestBody(
          {
            type: "object",
            required: ["password", "code"],
            properties: {
              password: { type: "string", format: "password" },
              code: { type: "string", example: "123456" },
            },
          },
          { password: "ExamplePassword!123", code: "123456" },
        ),
        responses: {
          "200": response("MFA disabled.", ref("OkResponse")),
          "400": error(
            "Password or MFA proof is invalid.",
            "INVALID_MFA_PROOF",
          ),
          "401": standardErrors["401"],
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/mfa": {
      get: operation("Get MFA status", {
        description: "Tenant authentication required.",
        security: [{ cookieAuth: [] }],
        responses: {
          "200": response("MFA status returned.", {
            type: "object",
            properties: { enabled: { type: "boolean" } },
          }),
          "401": standardErrors["401"],
        },
      }),
    },
    "/api/auth/sessions": {
      get: operation("List tenant sessions", {
        description:
          "Tenant authentication required. Returns up to 500 session families for the current user.",
        security: [{ cookieAuth: [] }],
        responses: {
          "200": listResponse(
            "Sessions returned.",
            {
              type: "object",
              properties: {
                success: { type: "boolean" },
                statusCode: { type: "integer" },
                message: { type: "string" },
                data: { type: "array", items: { type: "object" } },
                meta: {
                  type: "object",
                  properties: { count: { type: "integer" } },
                },
              },
            },
            {
              success: true,
              statusCode: 200,
              message: "No sessions found. The data array is empty.",
              data: [],
              meta: { count: 0 },
            },
            {
              success: true,
              statusCode: 200,
              message: "Sessions fetched successfully. Data is available.",
              data: [{ id: "session_1", current: true }],
              meta: { count: 1 },
            },
          ),
          "401": standardErrors["401"],
        },
      }),
      delete: operation("Revoke all tenant sessions", {
        description:
          "Tenant authentication and CSRF required. Clears current tenant cookies.",
        security: tenant(),
        responses: {
          "200": response("Sessions revoked.", ref("OkResponse")),
          "401": standardErrors["401"],
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/auth/sessions/{familyId}": {
      delete: operation("Revoke one tenant session", {
        description:
          "Tenant authentication and CSRF required. Clears cookies only when revoking the current family.",
        security: tenant(),
        parameters: [idParameter("familyId", "Refresh-token family ID.")],
        responses: {
          "200": response("Session revoke processed.", {
            type: "object",
            properties: {
              ok: { type: "boolean" },
              signedOut: { type: "boolean" },
            },
          }),
          "401": standardErrors["401"],
          "403": standardErrors["403"],
        },
      }),
    },
    "/api/roles": {
      get: operation("List roles and permissions", {
        description:
          "Tenant roles:manage permission required. Returns normal seeded roles and custom roles within the current organization.",
        security: [{ cookieAuth: [] }],
        responses: {
          "200": listResponse(
            "Roles and permissions returned.",
            {
              type: "object",
              properties: {
                success: { type: "boolean" },
                statusCode: { type: "integer" },
                message: { type: "string" },
                data: {
                  type: "object",
                  properties: {
                    permissions: { type: "array", items: { type: "object" } },
                    customRoles: { type: "array", items: ref("CustomRole") },
                  },
                },
                meta: {
                  type: "object",
                  properties: {
                    permissionsCount: { type: "integer" },
                    customRolesCount: { type: "integer" },
                  },
                },
              },
            },
            {
              success: true,
              statusCode: 200,
              message:
                "No permissions or custom roles found. The data is empty.",
              data: { permissions: [], customRoles: [] },
              meta: { permissionsCount: 0, customRolesCount: 0 },
            },
            {
              success: true,
              statusCode: 200,
              message:
                "Permissions and custom roles fetched successfully. Data is available.",
              data: {
                permissions: [
                  {
                    role: "SALES_MANAGER",
                    permissions: [{ permission: "leads:read", scope: "TEAM" }],
                  },
                ],
                customRoles: [
                  {
                    id: "role_1",
                    organizationId: "org_1",
                    name: "Lead Executive",
                    code: "lead_executive",
                    active: true,
                  },
                ],
              },
              meta: { permissionsCount: 1, customRolesCount: 1 },
            },
          ),
          "401": standardErrors["401"],
          "403": standardErrors["403"],
        },
      }),
      post: operation("Create custom role", {
        description: "Tenant roles:manage permission and CSRF required.",
        security: tenant("roles:manage"),
        requestBody: requestBody(
          {
            type: "object",
            required: ["name", "code"],
            properties: {
              name: { type: "string", example: "Lead Executive" },
              code: { type: "string", example: "lead_executive" },
              description: { type: "string", example: "Can manage leads" },
            },
          },
          {
            name: "Lead Executive",
            code: "lead_executive",
            description: "Can manage leads",
          },
        ),
        responses: {
          "201": response("Role created.", {
            type: "object",
            properties: { item: ref("CustomRole") },
          }),
          "400": standardErrors["400"],
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "409": error(
            "Role name or code already exists in this organization.",
            "ROLE_EXISTS",
          ),
        },
      }),
    },
    "/api/roles/{id}": {
      patch: operation("Update custom role", {
        description:
          "Tenant roles:manage permission and CSRF required. Role is resolved within the current organization.",
        security: tenant("roles:manage"),
        parameters: [idParameter("id", "Custom role ID.")],
        requestBody: requestBody(
          {
            type: "object",
            properties: {
              name: { type: "string" },
              description: { type: ["string", "null"] },
              active: { type: "boolean" },
            },
          },
          { name: "Senior Lead Executive", active: true },
        ),
        responses: {
          "200": response("Role updated.", {
            type: "object",
            properties: { item: ref("CustomRole") },
          }),
          "400": standardErrors["400"],
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "404": error("Role not found in this organization.", "NOT_FOUND"),
        },
      }),
      delete: operation("Delete custom role", {
        description:
          "Tenant roles:manage permission and CSRF required. A role assigned to users cannot be deleted.",
        security: tenant("roles:manage"),
        parameters: [idParameter("id", "Custom role ID.")],
        responses: {
          "204": { description: "Role deleted." },
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "404": error("Role not found in this organization.", "NOT_FOUND"),
          "409": error("Role is assigned to users.", "ROLE_IN_USE"),
        },
      }),
    },
    "/api/roles/{id}/grants": {
      put: operation("Replace custom role grants", {
        description:
          "Tenant roles:manage permission and CSRF required. Replaces all existing grants for a tenant-scoped role.",
        security: tenant("roles:manage"),
        parameters: [idParameter("id", "Custom role ID.")],
        requestBody: requestBody(
          {
            type: "object",
            required: ["grants"],
            properties: {
              grants: {
                type: "array",
                maxItems: 100,
                items: ref("PermissionGrant"),
              },
            },
          },
          {
            grants: [
              { permission: "leads:read", scope: "ALL" },
              { permission: "leads:write", scope: "ALL" },
            ],
          },
        ),
        responses: {
          "200": response("Grants replaced.", {
            type: "object",
            properties: { item: ref("CustomRole") },
          }),
          "400": standardErrors["400"],
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "404": error("Role not found in this organization.", "NOT_FOUND"),
        },
      }),
    },
    "/api/roles/{id}/users/{userId}": {
      put: operation("Assign custom role to employee", {
        description:
          "Tenant users:manage permission and CSRF required. Both employee and role must belong to the current organization.",
        security: tenant("users:manage"),
        parameters: [
          idParameter("id", "Custom role ID."),
          idParameter("userId", "Employee user ID."),
        ],
        responses: {
          "200": response("Role assigned.", {
            type: "object",
            properties: { item: ref("User") },
          }),
          "401": standardErrors["401"],
          "403": standardErrors["403"],
          "404": error(
            "Role or employee not found in this organization.",
            "NOT_FOUND",
          ),
        },
      }),
    },
  },
};

const options: Options = { definition, apis: [] };
export const openApiDocument = swaggerJSDoc(options);

// Keep the published Leads contract aligned with the Express router.
const apiDoc = openApiDocument as unknown as {
  paths: Record<string, Record<string, any>>;
  components: { schemas: Record<string, any> };
};
const leadSchemaNames = [
  "LegacyErrorResponse",
  "LeadStatsSummaryResponse",
  "LeadStatsStatusResponse",
  "LeadStatsSourceResponse",
  "LeadStatsCounsellorResponse",
  "LeadImportErrorsResponse",
  "MarkLeadLostRequest",
  "CreateLeadNoteRequest",
  "LeadNote",
  "AssignLeadRequest",
];
for (const name of leadSchemaNames) delete apiDoc.components.schemas[name];
for (const path of Object.keys(apiDoc.paths))
  if (
    path.startsWith("/api/crm/leads") ||
    path.startsWith("/api/crm/follow-ups") ||
    path === "/api/leads"
  )
    delete apiDoc.paths[path];
apiDoc.components.schemas.LeadPurpose = {
  type: "string",
  enum: [
    "COURSE_ENQUIRY",
    "ADMISSION",
    "FEES_PRICING",
    "DEMO_REQUEST",
    "CALLBACK_REQUEST",
    "OTHER",
  ],
};
apiDoc.components.schemas.FollowUpType = {
  type: "string",
  enum: ["CALL", "EMAIL", "WHATSAPP", "MEETING", "SECOND_CALL"],
};
apiDoc.components.schemas.CallOutcome = {
  type: "string",
  enum: [
    "CALL_PICKUP",
    "SWITCH_OFF",
    "NOT_REACHABLE",
    "NOT_ANSWERING",
    "NUMBER_DOES_NOT_EXIST",
    "INCOMING_NOT_AVAILABLE",
    "LEAD_DECLINE",
    "OTHER",
  ],
};
apiDoc.components.schemas.Lead.properties.purpose = ref("LeadPurpose");
apiDoc.components.schemas.Lead.properties.purposeNote = {
  type: ["string", "null"],
  maxLength: 500,
};
apiDoc.components.schemas.Lead.properties.phone = {
  type: ["string", "null"],
  pattern: "^(?:\\+91)?[0-9]{10}$",
  minLength: 10,
  maxLength: 13,
};
apiDoc.components.schemas.Lead.properties.source = {
  anyOf: [ref("LeadSource"), { type: "null" }],
};
apiDoc.components.schemas.Lead.properties.createdById = {
  type: ["string", "null"],
};
apiDoc.components.schemas.Lead.required = [
  "id",
  "organizationId",
  "assignedToId",
  "branchId",
  "createdById",
  "ownerId",
  "name",
  "phone",
  "email",
  "source",
  "purpose",
  "purposeNote",
  "course",
  "campaign",
  "status",
  "lostReason",
  "lostAt",
  "nextFollowUpAt",
  "createdAt",
  "updatedAt",
];
apiDoc.components.schemas.LeadExample = {
  ...apiDoc.components.schemas.Lead,
  example: {
    id: "clx9m2p8f0001abc123xyz456",
    organizationId: "org_northstar_01",
    ownerId: "usr_owner_01",
    assignedToId: "usr_counsellor_07",
    branchId: "br_mumbai_01",
    createdById: "usr_admin_01",
    name: "Aarav Sharma",
    phone: "9876543210",
    email: "aarav.sharma@example.test",
    course: "Data Analytics Diploma",
    source: "WEBSITE",
    purpose: "COURSE_ENQUIRY",
    purposeNote: null,
    campaign: "Winter Open House",
    status: "NEW",
    lostReason: null,
    lostAt: null,
    nextFollowUpAt: null,
    createdAt: "2026-12-02T08:30:00.000Z",
    updatedAt: "2026-12-02T08:30:00.000Z",
  },
};
apiDoc.components.schemas.CreateLeadRequest.description =
  "Purpose OTHER requires purposeNote. New leads must start in NEW status.";
apiDoc.components.schemas.CreateLeadRequest.properties = {
  name: { type: "string", minLength: 1, maxLength: 160 },
  phone: {
    type: ["string", "null"],
    pattern: "^(?:\\+91)?[0-9]{10}$",
    minLength: 10,
    maxLength: 13,
    example: "+919876543210",
  },
  email: { type: ["string", "null"], format: "email", maxLength: 254 },
  course: { type: ["string", "null"], maxLength: 160 },
  source: ref("LeadSource"),
  purpose: ref("LeadPurpose"),
  purposeNote: { type: ["string", "null"], maxLength: 500 },
  campaign: { type: ["string", "null"], maxLength: 160 },
  branchId: { type: "string" },
  ownerId: { type: "string" },
  assignedToId: { type: "string" },
  status: { type: "string", const: "NEW", default: "NEW" },
};
apiDoc.components.schemas.CreateLeadRequest.required = [
  "name",
  "source",
  "purpose",
];
apiDoc.components.schemas.UpdateLeadRequest.description =
  "LOST requires lostReason and leads:mark-lost permission. Moving out of LOST requires ALL scope.";
apiDoc.components.schemas.UpdateLeadRequest.properties.purpose =
  ref("LeadPurpose");
apiDoc.components.schemas.UpdateLeadRequest.properties.purposeNote = {
  type: ["string", "null"],
  maxLength: 500,
};
apiDoc.components.schemas.UpdateLeadRequest.properties.phone = {
  type: ["string", "null"],
  pattern: "^(?:\\+91)?[0-9]{10}$",
  minLength: 10,
  maxLength: 13,
};
apiDoc.components.schemas.UpdateLeadRequest.properties.areaName = {
  type: ["string", "null"],
  maxLength: 160,
};
apiDoc.components.schemas.UpdateLeadRequest.properties.pincode = {
  type: ["string", "null"],
  maxLength: 16,
};
apiDoc.components.schemas.UpdateLeadRequest.properties.lostReason = {
  type: "string",
  minLength: 1,
  maxLength: 500,
};
apiDoc.components.schemas.UpdateLeadRequest.properties.status =
  ref("LeadStatus");
apiDoc.components.schemas.LeadFollowUp.properties.type = ref("FollowUpType");
apiDoc.components.schemas.FollowUpStatus = {
  type: "string",
  enum: ["PENDING", "COMPLETED", "CANCELLED", "MISSED"],
};
apiDoc.components.schemas.LeadFollowUp.properties.status =
  ref("FollowUpStatus");
apiDoc.components.schemas.LeadFollowUp.properties.suggestMarkLost = {
  type: "boolean",
};
apiDoc.components.schemas.LeadFollowUp.properties.callOutcome = {
  anyOf: [ref("CallOutcome"), { type: "null" }],
};
apiDoc.components.schemas.LeadFollowUp.properties.outcomeReason = {
  type: ["string", "null"],
  maxLength: 500,
};
apiDoc.components.schemas.LeadFollowUp.properties.notes = {
  type: ["string", "null"],
  maxLength: 2000,
};
apiDoc.components.schemas.CreateLeadFollowUpRequest = {
  type: "object",
  additionalProperties: false,
  description:
    "Schedule a future follow-up. Outcome is recorded when it is completed.",
  required: ["type", "scheduledAt"],
  properties: {
    type: ref("FollowUpType"),
    notes: { type: ["string", "null"], maxLength: 2000 },
    scheduledAt: { type: "string", format: "date-time" },
  },
};
delete apiDoc.components.schemas.CompleteLeadFollowUpRequest;
delete apiDoc.components.schemas.CancelLeadFollowUpRequest;
delete apiDoc.components.schemas.RescheduleLeadFollowUpRequest;
apiDoc.components.schemas.LeadFollowUpActionRequest = {
  oneOf: [
    { type: "object", additionalProperties: false, required: ["action", "callOutcome"], properties: { action: { type: "string", const: "COMPLETE" }, callOutcome: ref("CallOutcome"), outcomeReason: { type: "string", maxLength: 500 }, notes: { type: ["string", "null"], maxLength: 2000 }, nextScheduledAt: { type: "string", format: "date-time" }, leadResponse: { type: "string", enum: ["INTERESTED", "NOT_SURE", "NOT_INTERESTED", "CALL_LATER"], description: "Only with CALL_PICKUP. Sets the lead to QUALIFIED, NOT_SURE, LOST or FOLLOW_UP. NOT_INTERESTED needs lostReason and leads:mark-lost; CALL_LATER needs nextScheduledAt." }, lostReason: { type: "string", maxLength: 500, description: "Only with NOT_INTERESTED or LEAD_DECLINE." } } },
    { type: "object", additionalProperties: false, required: ["action", "scheduledAt"], properties: { action: { type: "string", const: "RESCHEDULE" }, scheduledAt: { type: "string", format: "date-time" }, notes: { type: ["string", "null"], maxLength: 2000 } } },
    { type: "object", additionalProperties: false, required: ["action"], properties: { action: { type: "string", const: "CANCEL" }, notes: { type: ["string", "null"], maxLength: 2000 } } },
  ],
  discriminator: { propertyName: "action" },
};
apiDoc.components.schemas.LeadImportJobResponse.properties.data.properties.errors =
  {
    type: "array",
    maxItems: 50,
    items: {
      type: "object",
      properties: {
        rowNumber: { type: "integer" },
        name: { type: "string" },
        status: { type: "string" },
        field: { type: "string" },
        code: { type: "string" },
        message: { type: "string" },
      },
    },
  };
apiDoc.components.schemas.LeadImportJobResponse.properties.data.properties.errorsTotal =
  { type: "integer" };
const leadExample = apiDoc.components.schemas.LeadExample.example;
const leadEnvelope = (dataSchema: Schema, example: unknown) => ({
  type: "object",
  required: ["success", "message", "data"],
  properties: {
    success: { type: "boolean", example: true },
    message: { type: "string" },
    data: dataSchema,
  },
  example: {
    success: true,
    message: "Request completed successfully",
    data: example,
  },
});
const leadErrors = (codes: Array<[string, string, string]>) =>
  Object.fromEntries(
    codes.map(([status, code, message]) => [
      status,
      leadError(message, code, message),
    ]),
  );
const leadPermissionGrant = [
  "leads:read",
  "leads:create",
  "leads:update",
  "leads:assign",
  "leads:import",
  "leads:mark-lost",
];
const permissionGrant =
  apiDoc.components.schemas.PermissionGrant.properties.permission;
permissionGrant.enum = [
  ...new Set([...(permissionGrant.enum as string[]), ...leadPermissionGrant]),
];
const addedLeadOption = { type: ["string", "null"], maxLength: 100, description: "INTERNAL workspaces only. Code of an added option that works like the built-in value sent beside it. null chooses the built-in option." };
for (const field of ["purposeOption", "sourceOption"]) apiDoc.components.schemas.CreateLeadRequest.properties[field] = addedLeadOption;
for (const field of ["statusOption", "purposeOption", "sourceOption"]) apiDoc.components.schemas.UpdateLeadRequest.properties[field] = addedLeadOption;
apiDoc.components.schemas.BulkUpdateLeadStatusRequest.properties.statusOption = addedLeadOption;
for (const field of ["statusOption", "purposeOption", "sourceOption"])
  apiDoc.components.schemas.Lead.properties[field] = { type: "object", description: "Only on a lead with an added option.", properties: { code: { type: "string" }, label: { type: "string" } } };
const csrfGuide =
  "For curl/Postman: GET /api/csrf, then POST /api/auth/login with the returned X-CSRF-Token and retain the cookies. Send both cookies and X-CSRF-Token on every POST, PATCH, PUT, or DELETE.";
apiDoc.paths["/api/crm/leads"] = {
  post: leadOperation("Create lead", { description: `Requires leads:create. ${csrfGuide}`, security: tenant("leads:create"), requestBody: requestBody(ref("CreateLeadRequest"), { name: "Aarav Sharma", phone: "9876543210", email: "aarav.sharma@example.test", course: "Data Analytics Diploma", source: "WEBSITE", purpose: "COURSE_ENQUIRY", campaign: "Winter Open House" }), responses: { "201": response("Lead created.", leadEnvelope(ref("LeadExample"), leadExample)), ...leadErrors([["400", "VALIDATION_ERROR", "Purpose OTHER requires purposeNote."], ["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"]]) } }),
  get: leadOperation("List leads", { description: "Applies SELF/TEAM/ALL record scope. Optional id returns the same list shape with zero or one item.", security: tenant("leads:read"), parameters: [{ name: "id", in: "query", schema: { type: "string", maxLength: 128 } }, { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } }, { name: "search", in: "query", schema: { type: "string", maxLength: 200 } }, { name: "purpose", in: "query", schema: ref("LeadPurpose") }, { name: "status", in: "query", schema: ref("LeadStatus") }, { name: "source", in: "query", schema: ref("LeadSource") }, { name: "statusOption", in: "query", schema: { type: "string", maxLength: 128 } }, { name: "sourceOption", in: "query", schema: { type: "string", maxLength: 128 } }, { name: "campaign", in: "query", schema: { type: "string", maxLength: 160 } }, { name: "branchId", in: "query", schema: { type: "string", maxLength: 128 } }, { name: "assignedToId", in: "query", schema: { type: "string", maxLength: 128 } }, { name: "view", in: "query", description: "Ready-made list, matching the dashboard count of the same name.", schema: { type: "string", enum: ["UNTOUCHED", "INTERESTED", "NOT_SURE", "NOT_INTERESTED", "NOT_PICKED", "REMINDER_TODAY", "OVERDUE", "REGISTERED", "CANCELLED", "REFERRAL"] } }, { name: "dateFrom", in: "query", schema: { type: "string", format: "date-time" } }, { name: "dateTo", in: "query", schema: { type: "string", format: "date-time" } }, { name: "sortBy", in: "query", schema: { type: "string", enum: ["createdAt", "nextFollowUpAt"], default: "createdAt" } }, { name: "sortOrder", in: "query", schema: { type: "string", enum: ["asc", "desc"], default: "desc" } }], responses: { "200": response("Paginated lead list.", { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: { type: "array", items: ref("LeadExample") }, meta: { type: "object", properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } } } } }, { success: true, message: "Leads fetched successfully", data: [leadExample], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } }), ...leadErrors([["400", "VALIDATION_ERROR", "Invalid list filters"], ["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"]]) } }),
};
apiDoc.paths["/api/crm/leads/stats"] = { get: leadOperation("Get lead statistics", { description: "Returns summary, status, source, and counsellor statistics with shared date, branch, source, and campaign filters.", security: tenant("leads:read"), parameters: leadStatsParameters, responses: { "200": response("Lead statistics.", { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: { type: "object", required: ["summary", "byStatus", "bySource", "byCounsellor"], properties: { summary: { type: "object" }, byStatus: { type: "array", items: { type: "object" } }, bySource: { type: "array", items: { type: "object" } }, byCounsellor: { type: "array", items: { type: "object" } } } } } }, { success: true, message: "Lead statistics fetched successfully", data: { summary: { total: 43, newToday: 2, newThisWeek: 8, newThisMonth: 21, converted: 6, lost: 3, conversionRate: 13.95, overdueFollowUps: 4, followUpsDueToday: 5 }, byStatus: [{ status: "NEW", count: 12 }], bySource: [{ source: "WEBSITE", count: 19 }], byCounsellor: [{ assignedToId: "usr_counsellor_07", counsellor: { id: "usr_counsellor_07", name: "Priya Nair", email: "priya.nair@example.test" }, assigned: 15, converted: 3, lost: 1, conversionRate: 20, overdueFollowUps: 2 }] } }), ...leadErrors([["400", "INVALID_DATE_RANGE", "Date filters must be valid and no more than 366 days apart"], ["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"]]) } }) };
apiDoc.paths["/api/crm/leads/form-options"] = { get: leadOperation("Get the options of the lead dropdowns", { description: "INTERNAL workspaces only. Returns statuses, sources, purposes, followUpTypes, callResults and responses in their order, also those that are switched off. worksLike is the built-in value of an added option. isAutomatic options are set by the application and cannot be chosen.", security: tenant("leads:read"), responses: { "200": response("Options by list.", { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: { type: "object", additionalProperties: { type: "array", items: { type: "object", required: ["code", "label", "isActive"], properties: { code: { type: "string" }, label: { type: "string" }, isActive: { type: "boolean" }, worksLike: { type: "string" }, isAutomatic: { type: "boolean" } } } } } } }, { success: true, message: "Lead options fetched successfully", data: { statuses: [{ code: "NEW", label: "New", isActive: true }] } }), ...leadErrors([["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"]]) } }) };
apiDoc.paths["/api/crm/leads/dashboard"] = { get: leadOperation("Get the Lead Manager dashboard", { description: "Requires reports:read and applies its record scope. Returns lead counts for every list view, by status, source and counsellor, plus the branches of visible leads. Today is counted in India time.", security: tenant("reports:read"), parameters: leadStatsParameters, responses: { "200": response("Dashboard counts.", { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: { type: "object", required: ["total", "newToday", "views", "byStatus", "bySource", "byCounsellor", "branches"], properties: { total: { type: "integer" }, newToday: { type: "integer" }, views: { type: "object", additionalProperties: { type: "integer" } }, byStatus: { type: "array", items: { type: "object" } }, bySource: { type: "array", items: { type: "object" } }, byCounsellor: { type: "array", items: { type: "object" } }, branches: { type: "array", items: { type: "object" } } } } } }), ...leadErrors([["400", "INVALID_DATE_RANGE", "Date filters must be valid and no more than 366 days apart"], ["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"]]) } }) };
apiDoc.paths["/api/crm/leads/bulk/assign"] = { patch: leadOperation("Assign or reassign leads", { description: `A single assignment uses leadIds:[id]. ${csrfGuide}`, security: tenant("leads:assign"), requestBody: requestBody(ref("BulkAssignLeadsRequest"), { leadIds: ["clx9m2p8f0001abc123xyz456"], assignedToId: "usr_counsellor_07", reason: "Route to the Mumbai admissions team" }), responses: { "200": response("Assignment results.", ref("BulkLeadActionResponse"), { success: true, message: "1 of 1 leads assigned", data: { succeeded: ["clx9m2p8f0001abc123xyz456"], failed: [] } }), ...leadErrors([["400", "VALIDATION_ERROR", "Invalid assignment request"], ["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"]]) } }) };
apiDoc.paths["/api/crm/leads/bulk/status"] = { patch: leadOperation("Bulk update lead status", { description: "LOST is not accepted for bulk updates.", security: tenant("leads:update"), requestBody: requestBody(ref("BulkUpdateLeadStatusRequest"), { leadIds: ["clx9m2p8f0001abc123xyz456"], status: "QUALIFIED" }), responses: { "200": response("Status update results.", ref("BulkLeadActionResponse"), { success: true, message: "1 of 1 leads updated", data: { succeeded: ["clx9m2p8f0001abc123xyz456"], failed: [] } }), ...leadErrors([["400", "VALIDATION_ERROR", "LOST is not allowed in bulk status updates"], ["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"]]) } }) };
apiDoc.paths["/api/crm/leads/{id}"] = { patch: leadOperation("Update lead", { description: `Requires leads:update. LOST also requires leads:mark-lost and lostReason; reopening LOST requires ALL scope. ${csrfGuide}`, security: tenant("leads:update"), parameters: [idParameter("id", "Lead ID")], requestBody: { required: true, content: { "application/json": { schema: ref("UpdateLeadRequest"), examples: { qualified: { summary: "Update status", value: { status: "QUALIFIED" } }, lost: { summary: "Mark lost", value: { status: "LOST", lostReason: "Selected a different provider" } } } } } }, responses: { "200": response("Lead updated.", leadEnvelope(ref("LeadExample"), leadExample)), ...leadErrors([["400", "VALIDATION_ERROR", "lostReason is required for LOST"], ["401", "UNAUTHORIZED", "Authentication required"], ["403", "FORBIDDEN", "Permission denied"], ["404", "LEAD_NOT_FOUND", "Lead not found"], ["409", "LEAD_CLOSED", "Only users with ALL scope can reopen a lost lead"]]) } }) };
apiDoc.paths["/api/crm/leads/{id}/follow-ups"] = {
  post: leadOperation("Schedule follow-up", {
    description: `Lead must be assigned. Only assigned employee or TEAM/ALL scope may schedule. ${csrfGuide}`,
    security: tenant("leads:update"),
    parameters: [idParameter("id", "Lead ID")],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: ref("CreateLeadFollowUpRequest"),
          examples: {
            CALL: {
              summary: "CALL",
              value: {
                type: "CALL",
                scheduledAt: "2026-12-08T10:00:00.000Z",
                notes: "Discuss admission requirements",
              },
            },
            SECOND_CALL: {
              summary: "SECOND_CALL",
              value: {
                type: "SECOND_CALL",
                scheduledAt: "2026-12-08T10:00:00.000Z",
              },
            },
            EMAIL: {
              summary: "EMAIL",
              value: { type: "EMAIL", scheduledAt: "2026-12-08T10:00:00.000Z" },
            },
            WHATSAPP: {
              summary: "WHATSAPP",
              value: {
                type: "WHATSAPP",
                scheduledAt: "2026-12-08T10:00:00.000Z",
                notes: "Send course brochure",
              },
            },
            MEETING: {
              summary: "MEETING",
              value: {
                type: "MEETING",
                scheduledAt: "2026-12-08T10:00:00.000Z",
              },
            },
          },
        },
      },
    },
    responses: {
      "201": response(
        "Follow-up scheduled.",
        leadEnvelope(ref("LeadFollowUp"), {
          id: "fu_82k1m3p",
          leadId: "clx9m2p8f0001abc123xyz456",
          type: "CALL",
          notes: "Discussed admission requirements",
          scheduledAt: "2026-12-08T10:00:00.000Z",
          status: "PENDING",
          isOverdue: false,
          employee: {
            id: "usr_counsellor_07",
            name: "Priya Nair",
            email: "priya.nair@example.test",
          },
          createdBy: {
            id: "usr_counsellor_07",
            name: "Priya Nair",
            email: "priya.nair@example.test",
          },
          suggestMarkLost: false,
        }),
      ),
      ...leadErrors([
        ["400", "VALIDATION_ERROR", "Invalid follow-up details"],
        ["401", "UNAUTHORIZED", "Authentication required"],
        ["403", "FORBIDDEN", "Permission denied"],
        ["404", "LEAD_NOT_FOUND", "Lead not found"],
        ["409", "LEAD_NOT_ASSIGNED", "Lead must be assigned before follow-up"],
      ]),
    },
  }),
};
apiDoc.paths["/api/crm/leads/{id}/follow-ups/{followUpId}"] = {
  patch: leadOperation("Manage follow-up", {
    description: `COMPLETE records the outcome and may schedule a next follow-up; retry outcomes get a default next-day retry. RESCHEDULE reopens a PENDING follow-up at a future time. CANCEL closes a PENDING or MISSED follow-up without changing lead status. All changes and activity/audit entries use one tenant transaction. ${csrfGuide}`,
    security: tenant("leads:update"),
    parameters: [
      idParameter("id", "Lead ID"),
      idParameter("followUpId", "Follow-up ID"),
    ],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: ref("LeadFollowUpActionRequest"),
          examples: {
            "COMPLETE - CALL_PICKUP": {
              summary: "COMPLETE - CALL_PICKUP",
              value: {
                action: "COMPLETE",
                callOutcome: "CALL_PICKUP",
                nextScheduledAt: "2099-12-08T10:00:00.000Z",
              },
            },
            "COMPLETE - SWITCH_OFF": {
              summary: "COMPLETE - SWITCH_OFF",
              value: { action: "COMPLETE", callOutcome: "SWITCH_OFF" },
            },
            "COMPLETE - NOT_REACHABLE": {
              summary: "COMPLETE - NOT_REACHABLE",
              value: { action: "COMPLETE", callOutcome: "NOT_REACHABLE" },
            },
            "COMPLETE - NOT_ANSWERING": {
              summary: "COMPLETE - NOT_ANSWERING",
              value: { action: "COMPLETE", callOutcome: "NOT_ANSWERING" },
            },
            "COMPLETE - NUMBER_DOES_NOT_EXIST": {
              summary: "COMPLETE - NUMBER_DOES_NOT_EXIST",
              value: {
                action: "COMPLETE",
                callOutcome: "NUMBER_DOES_NOT_EXIST",
              },
            },
            "COMPLETE - INCOMING_NOT_AVAILABLE": {
              summary: "COMPLETE - INCOMING_NOT_AVAILABLE",
              value: {
                action: "COMPLETE",
                callOutcome: "INCOMING_NOT_AVAILABLE",
              },
            },
            "COMPLETE - LEAD_DECLINE": {
              summary: "COMPLETE - LEAD_DECLINE",
              value: { action: "COMPLETE", callOutcome: "LEAD_DECLINE" },
            },
            "COMPLETE - OTHER": {
              summary: "COMPLETE - OTHER",
              value: {
                action: "COMPLETE",
                callOutcome: "OTHER",
                outcomeReason: "Other outcome",
              },
            },
            RESCHEDULE: {
              summary: "RESCHEDULE",
              value: {
                action: "RESCHEDULE",
                scheduledAt: "2099-12-08T10:00:00.000Z",
                notes: "Customer requested another time",
              },
            },
            CANCEL: {
              summary: "CANCEL",
              value: { action: "CANCEL", notes: "Customer asked to cancel" },
            },
          },
        },
      },
    },
    responses: {
      "200": response(
        "Follow-up completed.",
        leadEnvelope(ref("LeadFollowUp"), {
          id: "fu_82k1m3p",
          leadId: "clx9m2p8f0001abc123xyz456",
          type: "CALL",
          callOutcome: "CALL_PICKUP",
          status: "COMPLETED",
          completedAt: "2026-12-03T07:00:00.000Z",
          isOverdue: false,
          suggestMarkLost: false,
        }),
      ),
      ...leadErrors([
        ["400", "VALIDATION_ERROR", "Invalid follow-up action"],
        ["401", "UNAUTHORIZED", "Authentication required"],
        ["403", "FORBIDDEN", "Permission denied"],
        ["404", "FOLLOW_UP_NOT_FOUND", "Follow-up not found"],
        ["400", "FOLLOW_UP_ALREADY_COMPLETED", "Follow-up already completed"],
      ]),
    },
  }),
};
apiDoc.paths["/api/crm/follow-ups"] = {
  get: leadOperation("List follow-ups", {
    description:
      "Filters by status, type, outcome, lead, employee, scheduled date range, and optional bucket. Applies existing lead scope.",
    security: tenant("leads:read"),
    parameters: [
      {
        name: "bucket",
        in: "query",
        schema: { type: "string", enum: ["today", "overdue", "upcoming"] },
      },
      { name: "status", in: "query", schema: ref("FollowUpStatus") },
      { name: "type", in: "query", schema: ref("FollowUpType") },
      { name: "callOutcome", in: "query", schema: ref("CallOutcome") },
      {
        name: "leadId",
        in: "query",
        schema: { type: "string", maxLength: 128 },
      },
      {
        name: "employeeId",
        in: "query",
        schema: { type: "string", maxLength: 128 },
      },
      {
        name: "from",
        in: "query",
        schema: { type: "string", format: "date-time" },
      },
      {
        name: "to",
        in: "query",
        schema: { type: "string", format: "date-time" },
      },
      {
        name: "page",
        in: "query",
        schema: { type: "integer", minimum: 1, default: 1 },
      },
      {
        name: "limit",
        in: "query",
        schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
    ],
    responses: {
      "200": response(
        "Follow-up list.",
        {
          type: "object",
          properties: {
            success: { type: "boolean" },
            message: { type: "string" },
            data: {
              type: "object",
              properties: {
                items: { type: "array", items: ref("LeadFollowUp") },
                total: { type: "integer" },
                page: { type: "integer" },
                limit: { type: "integer" },
              },
            },
          },
        },
        {
          success: true,
          message: "Follow-ups fetched successfully",
          data: { items: [], total: 0, page: 1, limit: 20 },
        },
      ),
      ...leadErrors([
        ["401", "UNAUTHORIZED", "Authentication required"],
        ["403", "FORBIDDEN", "Permission denied"],
      ]),
    },
  }),
};
apiDoc.paths["/api/crm/leads/{id}/activities"] = {
  get: leadOperation("Get lead activities", {
    description:
      "Returns the lead timeline including notes, calls, assignment, status, and lost events.",
    security: tenant("leads:read"),
    parameters: [idParameter("id", "Lead ID")],
    responses: {
      "200": response(
        "Lead activity timeline.",
        {
          type: "object",
          properties: {
            success: { type: "boolean" },
            message: { type: "string" },
            data: {
              type: "object",
              properties: {
                items: { type: "array", items: ref("LeadActivity") },
                total: { type: "integer" },
                page: { type: "integer" },
                limit: { type: "integer" },
              },
            },
          },
        },
        {
          success: true,
          message: "Lead activities fetched successfully",
          data: {
            items: [
              {
                id: "act_4d2f",
                leadId: "clx9m2p8f0001abc123xyz456",
                type: "FOLLOW_UP_SET",
                metadata: { type: "CALL", callOutcome: "CALL_PICKUP" },
                createdAt: "2026-12-03T07:00:00.000Z",
              },
            ],
            total: 1,
            page: 1,
            limit: 20,
          },
        },
      ),
      ...leadErrors([
        ["401", "UNAUTHORIZED", "Authentication required"],
        ["403", "FORBIDDEN", "Permission denied"],
        ["404", "LEAD_NOT_FOUND", "Lead not found"],
      ]),
    },
  }),
};
const clashPaging = [
  {
    name: "page",
    in: "query",
    schema: { type: "integer", minimum: 1, default: 1 },
  },
  {
    name: "limit",
    in: "query",
    schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
  },
];
const clashErrors = leadErrors([
  ["400", "VALIDATION_ERROR", "Invalid filters"],
  ["401", "UNAUTHORIZED", "Authentication required"],
  ["403", "FORBIDDEN", "Permission denied, or a SAAS workspace"],
]);
const reportFilters = [
  ...["search", "sources", "branchIds", "counsellorIds", "stateIds"].map(
    (name) => ({ name, in: "query", schema: { type: "string" } }),
  ),
  {
    name: "statuses",
    in: "query",
    description: "Comma-separated: FOLLOW_UP, UNTOUCHED, REGISTERED, CANCELLED.",
    schema: { type: "string" },
  },
  ...["from", "to"].map((name) => ({
    name,
    in: "query",
    description: "Upload date, as a whole day in India.",
    schema: { type: "string", format: "date" },
  })),
  {
    name: "sortBy",
    in: "query",
    schema: {
      type: "string",
      enum: [
        "counsellor",
        "source",
        "branch",
        "name",
        "fatherName",
        "phone",
        "country",
        "state",
        "createdAt",
        "status",
      ],
      default: "createdAt",
    },
  },
  {
    name: "sortOrder",
    in: "query",
    schema: { type: "string", enum: ["asc", "desc"], default: "desc" },
  },
];
apiDoc.paths["/api/crm/leads/report"] = {
  get: leadOperation("Lead report", {
    description:
      "INTERNAL workspaces only. Requires leads:read and reports:read. Returns one page of leads and the card totals for the same filters.",
    security: tenant("leads:read"),
    parameters: [...clashPaging, ...reportFilters],
    responses: { "200": { description: "Leads and totals" }, ...clashErrors },
  }),
};
apiDoc.paths["/api/crm/leads/report/options"] = {
  get: leadOperation("Lead report filter names", {
    description:
      "INTERNAL workspaces only. Requires leads:read and reports:read. Lists only names used by leads the caller can open.",
    security: tenant("leads:read"),
    responses: { "200": { description: "Filter names" }, ...clashErrors },
  }),
};
apiDoc.paths["/api/crm/leads/report/export"] = {
  get: leadOperation("Export the lead report", {
    description:
      "INTERNAL workspaces only. Requires leads:read, reports:read and leads:export. Without page, every matching lead is exported: up to 50,000 for xlsx and 200,000 for csv, otherwise 413.",
    security: tenant("leads:export"),
    parameters: [
      ...clashPaging,
      ...reportFilters,
      {
        name: "format",
        in: "query",
        required: true,
        schema: { type: "string", enum: ["xlsx", "csv"] },
      },
    ],
    responses: { "200": { description: "The file" }, ...clashErrors },
  }),
};
apiDoc.paths["/api/crm/leads/clashes"] = {
  get: leadOperation("List clash leads", {
    description:
      "INTERNAL workspaces only. Requires leads:clash-view and leads:read. Returns only leads the caller can already open that someone tried to add again.",
    security: tenant("leads:clash-view"),
    parameters: [
      ...clashPaging,
      {
        name: "search",
        in: "query",
        schema: { type: "string", maxLength: 200 },
      },
      {
        name: "channel",
        in: "query",
        schema: {
          type: "string",
          enum: [
            "MANUAL",
            "CSV_IMPORT",
            "META",
            "GOOGLE",
            "WHATSAPP",
            "WEBSITE",
          ],
        },
      },
      {
        name: "matchedField",
        in: "query",
        schema: { type: "string", enum: ["PHONE", "EMAIL"] },
      },
      {
        name: "from",
        in: "query",
        schema: { type: "string", format: "date-time" },
      },
      {
        name: "to",
        in: "query",
        schema: { type: "string", format: "date-time" },
      },
    ],
    responses: {
      "200": response(
        "Clash leads.",
        { type: "object" },
        {
          success: true,
          message: "Clash leads fetched successfully",
          data: {
            items: [
              {
                id: "clx9m2p8f0001abc123xyz456",
                name: "Aarav Sharma",
                phone: "+919876543210",
                email: null,
                status: "NEW",
                priority: "HIGH",
                clashCount: 2,
                lastClashAt: "2026-12-28T06:30:00.000Z",
                assignedToId: "usr_counsellor_07",
                assignedTo: { id: "usr_counsellor_07", name: "Priya Rao" },
                createdAt: "2026-12-20T06:30:00.000Z",
                createdBy: { id: "usr_admin_01", name: "Neha Shah" },
                createdVia: null,
                latestAttempt: {
                  id: "cla_4d2f",
                  channel: "CSV_IMPORT",
                  matchedField: "PHONE",
                  submitted: { name: "Aarav S", phone: "9876543210" },
                  createdAt: "2026-12-28T06:30:00.000Z",
                  attemptedBy: { id: "usr_admin_01", name: "Neha Shah" },
                },
              },
            ],
            total: 1,
            page: 1,
            limit: 20,
          },
        },
      ),
      ...clashErrors,
    },
  }),
};
apiDoc.paths["/api/crm/leads/{id}/reminders"] = {
  post: leadOperation("Add a reminder", {
    description: `INTERNAL workspaces only. Requires leads:update. The date and time are India time and must not have passed. The caller is notified when the reminder is due. ${csrfGuide}`,
    security: tenant("leads:update"),
    parameters: [idParameter("id", "Lead ID")],
    requestBody: {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["date", "time"],
            properties: {
              date: { type: "string", format: "date", example: "2026-12-30" },
              time: { type: "string", example: "16:30" },
              note: { type: "string", maxLength: 500 },
            },
          },
        },
      },
    },
    responses: {
      "201": { description: "The saved reminder" },
      ...clashErrors,
      ...leadErrors([
        [
          "400",
          "INVALID_REMINDER_TIME",
          "This time has passed. Choose a later time.",
        ],
        ["404", "LEAD_NOT_FOUND", "Lead not found"],
      ]),
    },
  }),
};
const employeeManagementGuide = "INTERNAL workspaces only. Requires users:manage for the whole organization.";
const employeeChangeGuide = `${employeeManagementGuide} The caller cannot change themselves, an Organization Admin, or someone with more access than they have. ${csrfGuide}`;
const employeeManagementErrors = {
  "400": error("The details are invalid.", "VALIDATION_ERROR"),
  "401": error("Authentication is required.", "UNAUTHORIZED"),
  "403": error("The caller may not manage employees, or may not change this one.", "FORBIDDEN"),
};
const employeeManagementItemErrors = {
  ...employeeManagementErrors,
  "404": error("The employee is not in this organization, or was deleted.", "NOT_FOUND"),
};
const employeeIdParameter = idParameter("employeeId", "Employee account ID");
apiDoc.paths["/api/organization/employees/manage"] = {
  get: operation("List employees for Employee Management", {
    description: `${employeeManagementGuide} Students and deleted employees are left out. Search covers name, username, mobile and employee ID. passwordSaved is returned to Organization Admins only. Passwords are never returned here.`,
    security: tenant("users:manage"),
    parameters: [
      { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
      { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
      { name: "search", in: "query", schema: { type: "string", maxLength: 200 } },
      { name: "type", in: "query", description: "role:<built-in role> or custom:<custom role ID>", schema: { type: "string", example: "role:COUNSELLOR" } },
      { name: "status", in: "query", schema: { type: "string", enum: ["ACTIVE", "INACTIVE", "INVITED"] } },
    ],
    responses: { "200": response("One page of employees, with page totals in meta."), ...employeeManagementErrors },
  }),
};
apiDoc.paths["/api/organization/employees/manage/options"] = {
  get: operation("Get Employee Management choices", {
    description: `${employeeManagementGuide} Returns roles, custom roles, departments with their permission scopes, the widest scope the caller may give for each permission, possible superiors, active branches, and whether saved passwords can be viewed.`,
    security: tenant("users:manage"),
    responses: { "200": response("The choices for filters and forms."), "401": employeeManagementErrors["401"], "403": employeeManagementErrors["403"] },
  }),
};
apiDoc.paths["/api/organization/employees"] = {
  ...apiDoc.paths["/api/organization/employees"],
  post: operation("Add an employee", {
    description: `${employeeManagementGuide} The account is active at once and the login details are emailed. The account is kept when the email fails; emailSent is then false. The password is never returned. The caller cannot give more access than they have. Limited, with the password routes, to 60 requests in 15 minutes. ${csrfGuide}`,
    security: tenant("users:manage"),
    requestBody: requestBody(
      {
        type: "object",
        required: ["name", "email", "phone", "department", "branchIds", "password", "permissions"],
        properties: {
          name: { type: "string", maxLength: 160 },
          email: { type: "string", format: "email" },
          phone: { type: "string" },
          department: { type: "string", description: "role:<built-in role> or custom:<custom role ID>" },
          branchIds: { type: "array", minItems: 1, items: { type: "string" } },
          password: { type: "string", format: "password" },
          designation: { type: "string", nullable: true, maxLength: 120 },
          managerId: { type: "string", nullable: true, description: "The superior. For information only." },
          permissions: { type: "array", items: { type: "string" }, description: "Everything the employee may do. Department permissions left out are removed." },
        },
      },
      { name: "Asha Rao", email: "asha@example.com", phone: "9876543210", department: "role:COUNSELLOR", branchIds: ["<branch ID>"], password: "<password>", permissions: ["leads:read"] },
    ),
    responses: { "201": response("Employee added, with id and emailSent."), ...employeeManagementErrors, "409": error("The email belongs to another account.", "EMAIL_IN_USE") },
  }),
};
apiDoc.paths["/api/organization/employees/{employeeId}/login-details"] = {
  post: operation("Email an employee's login details again", {
    description: `${employeeChangeGuide} Sends the saved password to the employee's own email. It is never returned.`,
    security: tenant("users:manage"),
    parameters: [employeeIdParameter],
    responses: { "200": response("Login details sent."), ...employeeManagementItemErrors, "409": error("The employee is not active (EMPLOYEE_NOT_ACTIVE), or no readable password is saved.", "PASSWORD_NOT_SAVED"), "502": error("The email could not be sent.", "EMAIL_NOT_SENT") },
  }),
};
apiDoc.paths["/api/organization/employees/{employeeId}/summary"] = {
  get: operation("Get an employee's dashboard summary", {
    description: `${employeeManagementGuide} Read-only. leads and followUps are null when the caller cannot read every lead.`,
    security: tenant("users:manage"),
    parameters: [employeeIdParameter],
    responses: { "200": response("Details, lead counts and follow-up counts."), ...employeeManagementItemErrors },
  }),
};
apiDoc.paths["/api/organization/employees/{employeeId}"] = {
  patch: operation("Edit an employee", {
    description: `${employeeChangeGuide} An Organization Admin may still edit their own details and those of other admins. branchIds replaces the employee's branches.`,
    security: tenant("users:manage"),
    parameters: [employeeIdParameter],
    requestBody: requestBody(
      {
        type: "object",
        properties: {
          name: { type: "string", maxLength: 160 },
          phone: { type: "string", nullable: true },
          designation: { type: "string", nullable: true, maxLength: 120 },
          managerId: { type: "string", nullable: true, description: "The superior. For information only." },
          branchIds: { type: "array", items: { type: "string" } },
        },
      },
      { name: "Asha Rao", designation: "Senior Counsellor" },
    ),
    responses: { "200": response("Employee updated."), ...employeeManagementItemErrors },
  }),
  delete: operation("Delete an employee", {
    description: `${employeeChangeGuide} Hides and signs out the employee. History, assigned leads, the employee ID and the email are kept.`,
    security: tenant("users:manage"),
    parameters: [employeeIdParameter],
    responses: { "200": response("Employee deleted."), ...employeeManagementItemErrors },
  }),
};
apiDoc.paths["/api/organization/employees/{employeeId}/status"] = {
  put: operation("Activate or deactivate an employee", {
    description: `${employeeChangeGuide} Deactivating signs the employee out.`,
    security: tenant("users:manage"),
    parameters: [employeeIdParameter],
    requestBody: requestBody({ type: "object", required: ["status"], properties: { status: { type: "string", enum: ["ACTIVE", "INACTIVE"] } } }, { status: "INACTIVE" }),
    responses: { "200": response("Status changed."), ...employeeManagementItemErrors, "409": error("The employee has no password yet (INVITATION_PENDING or PASSWORD_REQUIRED). Reset it first.", "PASSWORD_REQUIRED") },
  }),
};
apiDoc.paths["/api/organization/employees/{employeeId}/password"] = {
  put: operation("Reset an employee's password", {
    description: `${employeeChangeGuide} Signs the employee out. An employee who was only invited becomes active, and the invitation is cancelled. Limited to 60 requests in 15 minutes.`,
    security: tenant("users:manage"),
    parameters: [employeeIdParameter],
    requestBody: requestBody({ type: "object", required: ["password"], properties: { password: { type: "string", format: "password" } } }, { password: "<new password>" }),
    responses: { "200": response("Password changed."), ...employeeManagementItemErrors },
  }),
};
apiDoc.paths["/api/organization/employees/{employeeId}/password/reveal"] = {
  post: operation("View an employee's password", {
    description: `INTERNAL workspaces only. Organization Admin only. Every view is written to the audit log. Limited to 60 requests in 15 minutes. ${csrfGuide}`,
    security: tenant("users:manage"),
    parameters: [employeeIdParameter],
    responses: { "200": response("The saved password. Never cached."), ...employeeManagementItemErrors, "409": error("No readable copy is saved. Reset the password first.", "PASSWORD_NOT_SAVED") },
  }),
};
apiDoc.paths["/api/crm/leads/{id}/clashes"] = {
  get: leadOperation("Get clash history", {
    description:
      "INTERNAL workspaces only. Requires leads:clash-view and leads:read. attemptedBy is null for integrations. When an integration created the lead, createdVia names it and createdBy is null; both are null when an old lead has no stored creator.",
    security: tenant("leads:clash-view"),
    parameters: [idParameter("id", "Lead ID"), ...clashPaging],
    responses: {
      "200": response(
        "Blocked attempts, newest first.",
        { type: "object" },
        {
          success: true,
          message: "Clash history fetched successfully",
          data: {
            lead: {
              id: "clx9m2p8f0001abc123xyz456",
              createdAt: "2026-12-20T06:30:00.000Z",
              createdBy: { id: "usr_admin_01", name: "Neha Shah" },
              createdVia: null,
              assignedTo: { id: "usr_counsellor_07", name: "Priya Rao" },
            },
            items: [
              {
                id: "cla_4d2f",
                channel: "CSV_IMPORT",
                matchedField: "PHONE",
                submitted: { name: "Aarav S", phone: "9876543210" },
                createdAt: "2026-12-28T06:30:00.000Z",
                attemptedBy: { id: "usr_admin_01", name: "Neha Shah" },
              },
            ],
            total: 1,
            page: 1,
            limit: 20,
          },
        },
      ),
      ...clashErrors,
      ...leadErrors([["404", "LEAD_NOT_FOUND", "Lead not found"]]),
    },
  }),
};
apiDoc.paths["/api/crm/leads/import"] = {
  post: leadOperation("Import leads from CSV", {
    description: `CSV headers must match the downloadable template, in any order. Lead Source, State, and Branch cells accept tenant record names or IDs. Invalid optional fields are cleared with warnings; invalid required row values are reported without stopping other rows. UTF-8 CSV only, up to 5 MB and 5000 rows. ${csrfGuide}`,
    security: tenant("leads:import"),
    requestBody: {
      required: true,
      content: {
        "multipart/form-data": {
          schema: ref("LeadImportUploadRequest"),
          example: {
            file: "leads.csv",
            duplicateMode: "SKIP",
            dryRun: "false",
          },
        },
      },
    },
    responses: {
      "202": response(
        "Import queued.",
        leadEnvelope(
          {
            type: "object",
            properties: {
              jobId: { type: "string" },
              status: { type: "string" },
              totalRows: { type: "integer" },
              warnings: { type: "array", items: { type: "string" } },
            },
          },
          {
            jobId: "job_20261203_mumbai_01",
            status: "QUEUED",
            totalRows: 24,
            warnings: [],
          },
        ),
      ),
      ...leadErrors([
        ["400", "VALIDATION_ERROR", "Invalid import options or CSV"],
        ["401", "UNAUTHORIZED", "Authentication required"],
        ["403", "FORBIDDEN", "Import or create permission denied"],
        ["409", "IMPORT_ALREADY_RUNNING", "An import is already running"],
      ]),
    },
  }),
};
apiDoc.paths["/api/crm/leads/import/jobs"] = {
  get: leadOperation("List import jobs", {
    security: tenant("leads:import"),
    parameters: [
      { name: "page", in: "query", schema: { type: "integer", default: 1 } },
      {
        name: "limit",
        in: "query",
        schema: { type: "integer", default: 20, maximum: 100 },
      },
    ],
    responses: {
      "200": response("Import jobs.", ref("LeadImportJobsResponse"), {
        success: true,
        message: "Import jobs fetched successfully",
        data: {
          items: [
            {
              id: "job_20261203_mumbai_01",
              sourceFileName: "december-leads.csv",
              status: "COMPLETED_WITH_ERRORS",
              totalRows: 24,
              created: 20,
              updated: 0,
              skipped: 2,
              failed: 2,
              createdAt: "2026-12-03T06:30:00.000Z",
              startedAt: "2026-12-03T06:30:05.000Z",
              finishedAt: "2026-12-03T06:30:12.000Z",
              warnings: [],
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
        },
      }),
      ...leadErrors([
        ["400", "VALIDATION_ERROR", "Invalid pagination"],
        ["401", "UNAUTHORIZED", "Authentication required"],
        ["403", "FORBIDDEN", "Permission denied"],
      ]),
    },
  }),
};
apiDoc.paths["/api/crm/leads/import/jobs/{jobId}"] = {
  get: leadOperation("Get import job status and errors", {
    description:
      "Returns at most the first 50 sanitized error rows. Add ?format=csv to download the full sanitized errors CSV.",
    security: tenant("leads:import"),
    parameters: [
      idParameter("jobId", "Import job ID"),
      {
        name: "format",
        in: "query",
        schema: { type: "string", enum: ["csv"] },
      },
    ],
    responses: {
      "200": response(
        "Import job status, or full sanitized CSV when format=csv.",
        ref("LeadImportJobResponse"),
        {
          success: true,
          message: "Import job fetched successfully",
          data: {
            id: "job_20261203_mumbai_01",
            sourceFileName: "december-leads.csv",
            status: "COMPLETED_WITH_ERRORS",
            totalRows: 24,
            created: 20,
            updated: 0,
            imported: 20,
            skipped: 2,
            failed: 2,
            errorsTotal: 4,
            errors: [
              {
                rowNumber: 8,
                name: "Meera Iyer",
                status: "FAILED",
                field: "phone",
                code: "ROW_VALIDATION_FAILED",
                message: "Phone must contain exactly 10 digits",
              },
            ],
          },
        },
      ),
      ...leadErrors([
        ["401", "UNAUTHORIZED", "Authentication required"],
        ["403", "FORBIDDEN", "Permission denied"],
        ["404", "IMPORT_JOB_NOT_FOUND", "Import job not found"],
      ]),
    },
  }),
};
apiDoc.paths["/api/crm/leads/import/jobs/{jobId}"].get.responses["200"].content[
  "text/csv"
] = {
  schema: { type: "string" },
  example:
    "rowNumber,name,phone,field,code,error\r\n8,Meera Iyer,123,phone,ROW_VALIDATION_FAILED,Invalid phone\r\n",
};

apiDoc.paths["/api/webhooks/meta"] = {
  get: operation("Verify Meta webhook", {
    description:
      "Meta calls this endpoint during webhook setup. Supply the configured verify token; the `hub.challenge` value is returned as plain text. This GET route is safe and does not use CSRF validation.",
    parameters: [
      {
        name: "hub.mode",
        in: "query",
        required: true,
        schema: { type: "string", enum: ["subscribe"] },
      },
      {
        name: "hub.verify_token",
        in: "query",
        required: true,
        description: "The configured Meta webhook verify token.",
        schema: { type: "string" },
      },
      {
        name: "hub.challenge",
        in: "query",
        required: true,
        description: "Challenge value returned after successful verification.",
        schema: { type: "string" },
      },
    ],
    responses: {
      "200": {
        description: "Verification challenge.",
        content: {
          "text/plain": {
            schema: { type: "string", example: "challenge-value" },
          },
        },
      },
      "403": response("Handshake parameters or verify token are invalid."),
    },
  }),
  post: operation("Receive Meta lead events", {
    description:
      "Accepts the raw JSON webhook body only when its HMAC-SHA256 signature matches `META_APP_SECRET`. Valid lead events are queued for asynchronous processing. Limited to 300 requests per minute with a 1 MB body limit. This exact POST path is exempt from CSRF validation; origin validation remains active.",
    parameters: [
      {
        name: "X-Hub-Signature-256",
        in: "header",
        required: true,
        description: "Meta HMAC-SHA256 signature of the raw request body.",
        schema: { type: "string", pattern: "^sha256=[a-fA-F0-9]{64}$" },
      },
    ],
    requestBody: requestBody(
      {
        type: "object",
        description:
          "Meta Page webhook envelope. Lead changes use field `leadgen`; unrelated changes are acknowledged and ignored.",
        properties: {
          object: { type: "string", example: "page" },
          entry: {
            type: "array",
            items: {
              type: "object",
              properties: {
                changes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      field: { type: "string", example: "leadgen" },
                      value: {
                        type: "object",
                        properties: {
                          leadgen_id: { type: "string" },
                          page_id: { type: "string" },
                          form_id: { type: "string" },
                          ad_id: { type: "string" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      {
        object: "page",
        entry: [
          {
            changes: [
              {
                field: "leadgen",
                value: {
                  leadgen_id: "lead-id",
                  page_id: "page-id",
                  form_id: "form-id",
                },
              },
            ],
          },
        ],
      },
    ),
    responses: {
      "200": {
        description: "Event accepted or ignored.",
        content: {
          "text/plain": {
            schema: { type: "string", example: "EVENT_RECEIVED" },
          },
        },
      },
      "400": response("Request body is malformed or has an invalid envelope."),
      "401": response("Webhook signature is missing or invalid."),
      "413": response("Request body exceeds the 1 MB limit."),
      "503": response("Lead event could not be persisted; Meta may retry."),
    },
  }),
};

apiDoc.paths["/api/webhooks/google-leads"] = {
  post: operation("Receive Google lead form submissions", {
    description:
      "Authenticates `form_id` against an active GOOGLE connection and compares `google_key` with its encrypted secret. Google Ads and YouTube lead forms use this same route and connection; the current payload does not distinguish YouTube for separate campaign tagging. Limited to 300 requests per minute with a 32 KB JSON body limit. This exact POST path is exempt from CSRF validation; origin validation remains active.",
    requestBody: requestBody(
      {
        type: "object",
        required: ["lead_id", "form_id", "google_key", "user_column_data"],
        properties: {
          lead_id: { type: "string", minLength: 1, maxLength: 255 },
          form_id: {
            oneOf: [
              { type: "string", minLength: 1, maxLength: 255 },
              { type: "integer" },
            ],
          },
          campaign_id: {
            oneOf: [
              { type: "string", minLength: 1, maxLength: 255 },
              { type: "integer" },
            ],
          },
          google_key: { type: "string", minLength: 1, writeOnly: true },
          is_test: { type: "boolean" },
          api_version: {
            oneOf: [{ type: "string", maxLength: 64 }, { type: "integer" }],
          },
          user_column_data: {
            type: "array",
            maxItems: 100,
            items: {
              type: "object",
              required: ["column_id", "string_value"],
              properties: {
                column_id: { type: "string", minLength: 1, maxLength: 255 },
                column_name: { type: "string", maxLength: 255 },
                string_value: { type: "string", maxLength: 8192 },
              },
            },
          },
        },
      },
      {
        lead_id: "google-lead-id",
        form_id: "google-form-id",
        campaign_id: "google-campaign-id",
        google_key: "<configured form key>",
        is_test: true,
        user_column_data: [
          { column_id: "FULL_NAME", string_value: "Sample Lead" },
          { column_id: "EMAIL", string_value: "sample@example.test" },
          { column_id: "PHONE_NUMBER", string_value: "+919876543210" },
        ],
      },
    ),
    responses: {
      "200": response(
        "Request processed, ignored, or rejected as an invalid lead.",
        {
          type: "object",
          required: ["success"],
          properties: { success: { type: "boolean", const: true } },
        },
        { success: true },
      ),
      "400": response(
        "Malformed JSON or invalid payload schema.",
        {
          type: "object",
          properties: { success: { type: "boolean", const: false } },
        },
        { success: false },
      ),
      "401": response(
        "Form connection is unknown/inactive or the key does not match.",
        {
          type: "object",
          properties: { success: { type: "boolean", const: false } },
        },
        { success: false },
      ),
      "413": response(
        "Request body exceeds the 32 KB limit.",
        {
          type: "object",
          properties: { success: { type: "boolean", const: false } },
        },
        { success: false },
      ),
      "500": response(
        "Unexpected processing error.",
        {
          type: "object",
          properties: { success: { type: "boolean", const: false } },
        },
        { success: false },
      ),
    },
  }),
};

apiDoc.paths["/api/webhooks/whatsapp"] = {
  get: operation("Verify WhatsApp webhook", {
    description:
      "Completes the provider verification handshake using the configured WhatsApp verify token. Returns `hub.challenge` as plain text on success. This GET route is safe and does not use CSRF validation.",
    parameters: [
      {
        name: "hub.mode",
        in: "query",
        required: true,
        schema: { type: "string", enum: ["subscribe"] },
      },
      {
        name: "hub.verify_token",
        in: "query",
        required: true,
        description: "The configured WhatsApp webhook verify token.",
        schema: { type: "string" },
      },
      {
        name: "hub.challenge",
        in: "query",
        required: true,
        schema: { type: "string" },
      },
    ],
    responses: {
      "200": {
        description: "Verification challenge.",
        content: {
          "text/plain": {
            schema: { type: "string", example: "challenge-value" },
          },
        },
      },
      "403": response("Handshake parameters or verify token are invalid."),
    },
  }),
  post: operation("Receive WhatsApp messages", {
    description:
      "Verifies the raw request body with HMAC-SHA256 using `WHATSAPP_APP_SECRET`. Referral messages are mapped to an active WHATSAPP connection by `phone_number_id`; duplicates and ignored messages are acknowledged. Limited to 300 requests per minute with a 1 MB body limit. This exact POST path is exempt from CSRF validation; origin validation remains active.",
    parameters: [
      {
        name: "X-Hub-Signature-256",
        in: "header",
        required: true,
        description: "Meta HMAC-SHA256 signature of the raw request body.",
        schema: { type: "string", pattern: "^sha256=[a-fA-F0-9]{64}$" },
      },
    ],
    requestBody: requestBody(
      {
        type: "object",
        description:
          "WhatsApp Cloud API webhook envelope. The messages change contains `metadata.phone_number_id` and messages; only messages with a referral are ingested.",
        properties: {
          object: { type: "string", example: "whatsapp_business_account" },
          entry: {
            type: "array",
            items: {
              type: "object",
              properties: {
                changes: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      field: { type: "string", example: "messages" },
                      value: {
                        type: "object",
                        properties: {
                          metadata: {
                            type: "object",
                            properties: { phone_number_id: { type: "string" } },
                          },
                          messages: {
                            type: "array",
                            items: { type: "object" },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      {
        object: "whatsapp_business_account",
        entry: [
          {
            changes: [
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: "phone-number-id" },
                  messages: [
                    {
                      id: "message-id",
                      from: "919876543210",
                      referral: { ad_id: "ad-id" },
                      text: { body: "Interested in this course" },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ),
    responses: {
      "200": response(
        "Request processed, ignored, or duplicate.",
        {
          type: "object",
          required: ["success"],
          properties: { success: { type: "boolean", const: true } },
        },
        { success: true },
      ),
      "400": response(
        "Malformed JSON or invalid webhook envelope.",
        {
          type: "object",
          properties: { success: { type: "boolean", const: false } },
        },
        { success: false },
      ),
      "401": response(
        "Webhook signature is missing or invalid.",
        {
          type: "object",
          properties: { success: { type: "boolean", const: false } },
        },
        { success: false },
      ),
      "413": response("Request body exceeds the 1 MB limit."),
      "500": response(
        "Unexpected processing error.",
        {
          type: "object",
          properties: { success: { type: "boolean", const: false } },
        },
        { success: false },
      ),
    },
  }),
};

const collegeRecordSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    code: { type: ["string", "null"] },
    city: { type: "string" },
    country: { type: "string" },
    isActive: { type: "boolean" },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};
const collegeEnvelope = (data: Schema) => ({
  type: "object",
  properties: {
    success: { type: "boolean" },
    statusCode: { type: "integer" },
    message: { type: "string" },
    data,
    meta: { type: "object" },
  },
});
const collegeCommonErrors = {
  "401": error("Authentication is required.", "UNAUTHORIZED"),
  "403": error(
    "INTERNAL workspace and organization-wide college permission required.",
    "FORBIDDEN",
  ),
};
const collegeIdParams = [idParameter("id", "College ID.")];
apiDoc.paths["/api/organization/colleges"] = {
  get: operation("List colleges", {
    description:
      "Requires colleges:read in an INTERNAL workspace. Organization scope comes from the authenticated session. Inactive colleges are hidden unless includeInactive=true.",
    security: tenant("colleges:read"),
    parameters: [
      {
        name: "search",
        in: "query",
        schema: { type: "string", minLength: 1, maxLength: 120 },
      },
      {
        name: "includeInactive",
        in: "query",
        schema: { type: "boolean", default: false },
      },
    ],
    responses: {
      "200": response(
        "Colleges retrieved successfully.",
        collegeEnvelope({ type: "array", items: collegeRecordSchema }),
      ),
      ...collegeCommonErrors,
      "400": error("Invalid college filters.", "VALIDATION_ERROR"),
    },
  }),
  post: operation("Create a college", {
    description:
      "Requires colleges:manage, organization-wide scope, INTERNAL workspace, and CSRF. organizationId is taken from authentication.",
    security: tenant("colleges:manage"),
    requestBody: requestBody(
      {
        type: "object",
        additionalProperties: false,
        required: ["name", "city", "country"],
        properties: {
          name: { type: "string", maxLength: 200 },
          code: { type: ["string", "null"], maxLength: 80 },
          city: { type: "string", maxLength: 120 },
          country: { type: "string", maxLength: 120 },
        },
      },
      { name: "North College", city: "Delhi", country: "India" },
    ),
    responses: {
      "201": response(
        "College created successfully.",
        collegeEnvelope(collegeRecordSchema),
      ),
      ...collegeCommonErrors,
      "400": error("Invalid college details.", "VALIDATION_ERROR"),
      "409": error(
        "College name already exists in this organization.",
        "CONFLICT",
      ),
    },
  }),
};
apiDoc.paths["/api/organization/colleges/{id}"] = {
  get: operation("Get a college", {
    description:
      "Requires colleges:read. Other organizations' colleges return not found.",
    security: tenant("colleges:read"),
    parameters: collegeIdParams,
    responses: {
      "200": response(
        "College retrieved successfully.",
        collegeEnvelope(collegeRecordSchema),
      ),
      ...collegeCommonErrors,
      "404": error("College not found.", "NOT_FOUND"),
    },
  }),
  patch: operation("Update college details", {
    description:
      "Requires colleges:manage and CSRF. Only name, code, city, and country can change. Use the deactivate endpoint to set isActive=false; hard deletion is unavailable.",
    security: tenant("colleges:manage"),
    parameters: collegeIdParams,
    requestBody: requestBody(
      {
        type: "object",
        additionalProperties: false,
        minProperties: 1,
        properties: {
          name: { type: "string", maxLength: 200 },
          code: { type: ["string", "null"], maxLength: 80 },
          city: { type: "string", maxLength: 120 },
          country: { type: "string", maxLength: 120 },
        },
      },
      { name: "Updated College" },
    ),
    responses: {
      "200": response(
        "College updated successfully.",
        collegeEnvelope(collegeRecordSchema),
      ),
      ...collegeCommonErrors,
      "400": error("Invalid college details.", "VALIDATION_ERROR"),
      "404": error("College not found.", "NOT_FOUND"),
      "409": error(
        "College name already exists in this organization.",
        "CONFLICT",
      ),
    },
  }),
};
apiDoc.paths["/api/organization/colleges/{id}/deactivate"] = {
  patch: operation("Deactivate a college", {
    description:
      "Requires colleges:manage and CSRF. Sets isActive=false without deleting the college.",
    security: tenant("colleges:manage"),
    parameters: collegeIdParams,
    responses: {
      "200": response(
        "College deactivated successfully.",
        collegeEnvelope(collegeRecordSchema),
      ),
      ...collegeCommonErrors,
      "404": error("College not found.", "NOT_FOUND"),
    },
  }),
};
apiDoc.paths["/api/organization/colleges/{id}/employees"] = {
  get: operation("List employees assigned to a college", {
    description:
      "Requires colleges:read. Returns employee identity fields only for the authenticated organization.",
    security: tenant("colleges:read"),
    parameters: collegeIdParams,
    responses: {
      "200": response(
        "College employees retrieved successfully.",
        collegeEnvelope({
          type: "array",
          items: {
            type: "object",
            properties: {
              employeeId: { type: "string" },
              createdAt: { type: "string", format: "date-time" },
              employee: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                  role: { type: "string" },
                },
              },
            },
          },
        }),
      ),
      ...collegeCommonErrors,
      "404": error("College not found.", "NOT_FOUND"),
    },
  }),
};
apiDoc.paths["/api/organization/colleges/{id}/employees/{employeeId}"] = {
  post: operation("Assign an employee to a college", {
    description:
      "Requires colleges:manage and CSRF. Both records must belong to the authenticated organization; assignment and audit write are transactional.",
    security: tenant("colleges:manage"),
    parameters: [
      ...collegeIdParams,
      idParameter("employeeId", "Employee user ID."),
    ],
    responses: {
      "200": response(
        "Employee already has college access.",
        collegeEnvelope({ type: "object" }),
      ),
      "201": response(
        "Employee assigned successfully.",
        collegeEnvelope({ type: "object" }),
      ),
      ...collegeCommonErrors,
      "404": error("College or active employee not found.", "NOT_FOUND"),
      "409": error(
        "Inactive colleges cannot receive employee assignments.",
        "COLLEGE_INACTIVE",
      ),
    },
  }),
  delete: operation("Remove an employee from a college", {
    description:
      "Requires colleges:manage and CSRF. Removes only the access link for this organization and writes an audit entry.",
    security: tenant("colleges:manage"),
    parameters: [
      ...collegeIdParams,
      idParameter("employeeId", "Employee user ID."),
    ],
    responses: {
      "200": response(
        "Employee college access removed.",
        collegeEnvelope({ type: "null" }),
      ),
      ...collegeCommonErrors,
      "404": error("Employee college access not found.", "NOT_FOUND"),
    },
  }),
};

Object.assign(apiDoc.paths, admissionCellPaths, batchPaths, consultancyPaths, customFieldPaths, documentPaths, dropdownPaths, layoutPaths, paymentPaths);
describeLeadCustomFields(apiDoc.paths);
describeListLayouts(apiDoc.paths);

const tagForPath = (path: string) => {
  if (path.startsWith("/api/organization/batches")) return "Batches";
  if (path.startsWith("/api/organization/consultancy")) return "Consultancy";
  if (path.startsWith("/api/organization/documents")) return "Documents";
  if (path.startsWith("/api/organization/admission-cell")) return "Admission Cell";
  if (path.startsWith("/api/organization/dropdowns")) return "Dropdowns";
  if (path.startsWith("/api/organization/custom-fields")) return "Custom Fields";
  if (path.startsWith("/api/organization/layouts")) return "Layouts";
  if (path.startsWith("/api/organization/payments") || path.includes("registration-payment") || path.includes("payment-links")) return "Payments";
  if (path.startsWith("/api/organization/colleges")) return "Colleges";
  if (path.startsWith("/api/webhooks/")) return "Webhooks";
  if (path.startsWith("/api/platform/auth")) return "Platform Authentication";
  if (path.startsWith("/api/platform/organizations"))
    return "Organization Management";
  if (path.startsWith("/api/organization/employees")) return "Employees";
  if (path.startsWith("/api/auth")) return "Organization Authentication";
  if (path.startsWith("/api/roles")) return "Custom Roles";
  if (path.startsWith("/api/crm/follow-ups")) return "Leads";
  if (path.startsWith("/api/leads") || path.startsWith("/api/crm/leads"))
    return "Leads";
  return "System";
};

for (const [path, pathItem] of Object.entries(
  (
    openApiDocument as unknown as {
      paths: Record<string, Record<string, unknown>>;
    }
  ).paths,
)) {
  for (const operation of Object.values(pathItem)) {
    if (operation && typeof operation === "object")
      (operation as Record<string, unknown>).tags = [tagForPath(path)];
  }
}

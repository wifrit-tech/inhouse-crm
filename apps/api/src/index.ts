import "./lib/load-env.js";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { env } from "./lib/tokens.js";
import { CSRF_COOKIE, setCsrfCookie } from "./lib/cookies.js";
import { csrfTokensMatch, newCsrfToken } from "./lib/csrf.js";
import { openApiDocument } from "./config/swagger.js";
import { assertRlsSafeDatabaseRole, prisma } from "./lib/prisma.js";
import { authRouter } from "./modules/auth/routes.js";
import {
  crmFollowUpRouter,
  crmLeadRouter,
} from "./modules/leads/crm-routes.js";
import {
  integrationWebhookRouter,
  isIntegrationWebhookCsrfExempt,
} from "./modules/integrations/routes.js";
import { leadErrorHandler, sendLeadFailure } from "./modules/leads/http.js";
import { rolesRouter } from "./modules/roles/routes.js";
import { platformRouter } from "./modules/platform/routes.js";
import { employeeDirectoryRouter } from "./modules/employees/routes.js";
import { collegeRouter } from "./modules/colleges/routes.js";
import { lookupRouter } from "./modules/lookups/routes.js";
import { studentRouter } from "./modules/student/routes.js";
import { assertCloudinaryConfigured } from "./modules/student/cloudinary-storage.js";
import { studentStaffRouter } from "./modules/student/staff-routes.js";
import { agentRouter } from "./modules/agents/routes.js";
import { agentStudentRouter } from "./modules/agents/student-routes.js";
import {
  admissionRouter,
  accountPaymentRouter,
} from "./modules/admissions/routes.js";
import { backfillStudentRoles } from "./lib/access/student-role.js";
import { startLeadImportWorker } from "./modules/leads/import-worker.js";
import { startFollowUpWorker } from "./modules/leads/follow-up-worker.js";
import { startReminderWorker } from "./modules/leads/reminder-worker.js";
import { startVisaAlertWorker } from "./modules/admissions/visa-alert-worker.js";
import { startMetaWebhookWorker } from "./modules/integrations/meta-webhook-worker.js";
import { startPaymentLinkWorker } from "./modules/payments/link-worker.js";
import { errorHandler } from "./lib/errors.js";
import { sendError } from "./lib/errors.js";
import { notificationRouter } from "./modules/notifications/routes.js";
import { branchRouter } from "./modules/branches/routes.js";
import { batchRouter } from "./modules/batches/routes.js";
import { consultancyRouter } from "./modules/consultancy/routes.js";
import { documentRouter } from "./modules/documents/routes.js";
import { admissionCellRouter } from "./modules/admission-cell/routes.js";
import { hardCopyRouter } from "./modules/hard-copies/routes.js";
import { documentHandoverRouter } from "./modules/document-handovers/routes.js";
import { customFieldRouter } from "./modules/custom-fields/routes.js";
import { layoutRouter } from "./modules/layouts/routes.js";
import { dropdownRouter } from "./modules/dropdowns/routes.js";
import { admissionRoleApiBoundary } from "./middleware/admission-role-boundary.js";
assertCloudinaryConfigured();
const app = express();
const trustedOrigins = new Set([env.WEB_ORIGIN]);
if (env.NODE_ENV === "development")
  trustedOrigins.add(`http://localhost:${env.API_PORT}`);
const isTrustedOrigin = (origin: string | undefined) =>
  !origin || trustedOrigins.has(origin);
const isCrmLeadRequest = (req: express.Request) =>
  req.path === "/api/crm/leads" ||
  req.path.startsWith("/api/crm/leads/") ||
  req.path === "/api/crm/follow-ups" ||
  req.path.startsWith("/api/crm/follow-ups/");
const isIntegrationWebhook = (req: express.Request) =>
  isIntegrationWebhookCsrfExempt(req.method, req.path);
const sendRequestError = (
  req: express.Request,
  res: express.Response,
  status: number,
  reason: string,
  message: string,
) => {
  if (isCrmLeadRequest(req))
    return sendLeadFailure(res, status, {
      success: false,
      message:
        status === 403
          ? "You do not have permission to perform this action"
          : message,
      code: status === 403 ? "FORBIDDEN" : reason,
    });
  return sendError(req, res, status, reason, message);
};

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => callback(null, isTrustedOrigin(origin)),
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowedHeaders: [
      "Content-Type",
      "X-CSRF-Token",
      "X-Integration-Mock-Token",
      "X-Webhook-Key",
    ],
  }),
);
app.use(
  express.json({
    limit: "32kb",
    strict: true,
    type: (req) => {
      const rawWebhook =
        req.method === "POST" &&
        [
          "/api/webhooks/meta",
          "/api/webhooks/google-leads",
          "/api/webhooks/whatsapp",
          "/api/webhooks/website-leads",
          "/api/webhooks/razorpay",
        ].includes(req.url?.split("?")[0] ?? "");
      const contentType = req.headers["content-type"]
        ?.split(";")[0]
        ?.trim()
        .toLowerCase();
      return !rawWebhook && contentType === "application/json";
    },
  }),
);
app.use(cookieParser());
app.use("/api", admissionRoleApiBoundary);
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use((req, res, next) => {
  if (isIntegrationWebhook(req)) {
    next();
    return;
  }
  const token = req.cookies?.[CSRF_COOKIE] ?? newCsrfToken();
  res.locals.csrfToken = token;
  if (!req.cookies?.[CSRF_COOKIE]) setCsrfCookie(res, token);
  next();
});
app.use((req, res, next) => {
  const origin = req.get("origin");

  if (!isTrustedOrigin(origin)) {
    sendRequestError(
      req,
      res,
      403,
      "ORIGIN_FORBIDDEN",
      "You do not have permission to access this resource.",
    );
    return;
  }

  const stateChanging = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);

  if (stateChanging && !isIntegrationWebhook(req)) {
    const cookieToken = req.cookies?.[CSRF_COOKIE];
    const headerToken = req.get("X-CSRF-Token");

    if (!csrfTokensMatch(cookieToken, headerToken)) {
      sendRequestError(
        req,
        res,
        403,
        "CSRF_VALIDATION_FAILED",
        "CSRF token is missing or invalid.",
      );
      return;
    }
  }

  next();
});

app.get("/api/health", (_req, res) =>
  res.json({ ok: true, message: "API is healthy." }),
);
app.get("/api/csrf", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    csrfToken: res.locals.csrfToken,
    message: "CSRF token retrieved successfully.",
  });
});
app.get("/api-docs.json", (_req, res) => res.json(openApiDocument));
app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(openApiDocument, {
    swaggerOptions: {
      persistAuthorization: true,
      requestInterceptor: (request: { headers?: Record<string, string> }) => {
        const documentCookie = (
          globalThis as unknown as { document?: { cookie?: string } }
        ).document?.cookie;
        const csrfCookie = documentCookie
          ?.split("; ")
          .find((value) => value.startsWith("crm_csrf="))
          ?.split("=")[1];
        if (csrfCookie) {
          request.headers ??= {};
          request.headers["X-CSRF-Token"] = decodeURIComponent(csrfCookie);
        }
        return request;
      },
    },
  }),
);

app.use("/api/auth", authRouter);
app.use("/api/crm/leads", crmLeadRouter);
app.use("/api/crm/follow-ups", crmFollowUpRouter);
app.use("/api/roles", rolesRouter);
app.use("/api/platform", platformRouter);
app.use("/api/organization/employees", employeeDirectoryRouter);
app.use("/api/organization/colleges", collegeRouter);
app.use("/api/organization/branches", branchRouter);
app.use("/api/organization/batches", batchRouter);
app.use("/api/organization/consultancy", consultancyRouter);
app.use("/api/organization/documents", documentRouter);
app.use("/api/organization/admission-cell", admissionCellRouter);
app.use("/api/organization/hard-copies", hardCopyRouter);
app.use("/api/organization/document-handovers", documentHandoverRouter);
app.use("/api/organization/lookups", lookupRouter);
app.use("/api/organization/dropdowns", dropdownRouter);
app.use("/api/organization/custom-fields", customFieldRouter);
app.use("/api/organization/layouts", layoutRouter);
app.use("/api/student", studentRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/admissions/agents", agentRouter);
app.use("/api/organization/admissions/agent-students", agentStudentRouter);
app.use("/api/organization/payments", accountPaymentRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/webhooks", integrationWebhookRouter);

app.use("/api/crm/leads", leadErrorHandler);
app.use("/api/crm/follow-ups", leadErrorHandler);
app.use(errorHandler);

try {
  await assertRlsSafeDatabaseRole();
} catch (error) {
  console.error(
    "Refusing to start: the database role must not bypass PostgreSQL RLS.",
    error,
  );
  await prisma.$disconnect();
  process.exitCode = 1;
  throw error;
}

await backfillStudentRoles();
const stopLeadImportWorker = await startLeadImportWorker();
const stopFollowUpWorker = await startFollowUpWorker();
const stopReminderWorker = startReminderWorker();
const stopVisaAlertWorker = startVisaAlertWorker();
const stopMetaWebhookWorker = startMetaWebhookWorker({
  environment: env.NODE_ENV,
  enabled: env.META_WORKER_ENABLED,
  pollIntervalMs: env.META_WORKER_POLL_INTERVAL_MS,
  batchSize: env.META_WORKER_BATCH_SIZE,
  leaseTimeoutMs: env.META_WORKER_LEASE_TIMEOUT_MS,
});
const stopPaymentLinkWorker = startPaymentLinkWorker();

const server = app.listen(env.API_PORT, () =>
  console.log(`CRM API listening on ${env.API_PORT}`),
);
const shutdown = async () => {
  const serverClosed = new Promise<void>((resolve) =>
    server.close(() => resolve()),
  );
  await stopMetaWebhookWorker();
  await stopLeadImportWorker();
  stopFollowUpWorker();
  stopReminderWorker();
  stopVisaAlertWorker();
  stopPaymentLinkWorker();
  await serverClosed;
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

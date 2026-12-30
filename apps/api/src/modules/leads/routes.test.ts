import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";

process.env.DATABASE_URL = "postgresql://crm_app:test@127.0.0.1:5432/crm_permissions_test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-with-at-least-32-characters";
process.env.JWT_PLATFORM_ACCESS_SECRET = "test-platform-access-secret-with-32-characters";
process.env.WEB_ORIGIN = "http://localhost:3000";
process.env.SMTP_HOST = "localhost";
process.env.SMTP_PORT = "1025";
process.env.SMTP_SECURE = "false";
process.env.SMTP_USER = "test@example.test";
process.env.SMTP_PASS = "test";
process.env.SMTP_SENDER_EMAIL = "test@example.test";
process.env.SMTP_SENDER_NAME = "CRM Test";
process.env.MFA_CHALLENGE_SECRET = "test-mfa-challenge-secret-32-characters";
process.env.MFA_ENCRYPTION_KEY = "test-mfa-encryption-secret-32-characters";
process.env.INTEGRATION_MOCK_SECRET = "test-integration-mock-secret-at-least-32";
const { crmFollowUpRouter, crmLeadRouter } = await import("./crm-routes.js");
const { registrationAccess } = await import("./import-routes.js");

test("lead student registration is denied in SaaS and passes Internal through existing service authorization", async () => {
  const check = (workspaceType: string) => new Promise<unknown>((resolve) => {
    registrationAccess(
      { workspaceType } as never,
      {} as never,
      (error?: unknown) => resolve(error),
    );
  });
  const saasError = await check("SAAS");
  assert.ok(saasError instanceof Error);
  assert.equal((saasError as { status?: number }).status, 403);
  assert.equal(await check("INTERNAL"), undefined);
});

test("lead and follow-up endpoints require authentication before data access", async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/crm/leads", crmLeadRouter);
  app.use("/api/crm/follow-ups", crmFollowUpRouter);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    for (const [method, path] of [["POST", "/api/crm/leads"], ["GET", "/api/crm/leads"], ["GET", "/api/crm/leads/stats"], ["GET", "/api/crm/leads/dashboard"], ["GET", "/api/crm/leads/lead-a"], ["GET", "/api/crm/leads/export"], ["GET", "/api/crm/leads/assignable-counsellors"], ["POST", "/api/crm/leads/register-student"], ["PATCH", "/api/crm/leads/bulk/assign"], ["PATCH", "/api/crm/leads/bulk/status"], ["PATCH", "/api/crm/leads/lead-a"], ["POST", "/api/crm/leads/lead-a/follow-ups"], ["PATCH", "/api/crm/leads/lead-a/follow-ups/follow-a"], ["GET", "/api/crm/leads/lead-a/activities"], ["GET", "/api/crm/follow-ups"], ["POST", "/api/crm/leads/import"], ["GET", "/api/crm/leads/import/jobs"], ["GET", "/api/crm/leads/import/jobs/job-a"]] as const) {
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`, { method });
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

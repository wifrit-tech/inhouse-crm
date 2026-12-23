import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";

process.env.DATABASE_URL = "postgresql://crm_app:test@127.0.0.1:5432/crm_permissions_test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-with-at-least-32-characters";
process.env.JWT_PLATFORM_ACCESS_SECRET = "test-platform-access-secret-with-at-least-32-characters";
process.env.WEB_ORIGIN = "http://localhost:3000";
process.env.SMTP_HOST = "localhost";
process.env.SMTP_PORT = "1025";
process.env.SMTP_SECURE = "false";
process.env.SMTP_USER = "test@example.test";
process.env.SMTP_PASS = "test";
process.env.SMTP_SENDER_EMAIL = "test@example.test";
process.env.SMTP_SENDER_NAME = "CRM Test";
const { platformRouter, workspaceTypeSchema } = await import("./routes.js");
const { requirePlatformAuth } = await import("../../middleware/require-platform-auth.js");

test("platform login validates credentials and organization routes require platform auth", async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/platform", platformRouter);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/platform`;
    const invalid = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(invalid.status, 400);
    for (const [method, path] of [["GET", "/organizations"], ["POST", "/organizations"], ["PATCH", "/organizations/org-a/status"], ["PATCH", "/organizations/org-a/workspace-type"]] as const) {
      const response = await fetch(`${base}${path}`, { method });
      assert.equal(response.status, 401, `${method} ${path}`);
    }
    const workspaceTypeWithoutPlatformSession = await fetch(`${base}/organizations/org-a/workspace-type`, { method: "PATCH" });
    assert.equal(workspaceTypeWithoutPlatformSession.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("workspace type request accepts only SAAS or INTERNAL", () => {
  assert.equal(workspaceTypeSchema.safeParse({ workspaceType: "SAAS" }).success, true);
  assert.equal(workspaceTypeSchema.safeParse({ workspaceType: "INTERNAL" }).success, true);
  assert.equal(workspaceTypeSchema.safeParse({ workspaceType: "OTHER" }).success, false);
  assert.equal(workspaceTypeSchema.safeParse({}).success, false);
});

test("one-minute expired platform access token is distinguishable for silent refresh", async () => {
  const realNow = Date.now;
  let currentTime = realNow();
  Date.now = () => currentTime;
  const token = jwt.sign({
    platformAdminId: "admin-a",
    sessionId: "family-a",
    tokenType: "PLATFORM_ADMIN",
    scope: "platform",
    purpose: "platform-access",
  }, process.env.JWT_PLATFORM_ACCESS_SECRET!, {
    algorithm: "HS256",
    expiresIn: "1m",
    issuer: "crm-api",
    audience: "crm-platform",
  });
  currentTime += 60_001;

  const app = express();
  app.use(cookieParser());
  app.get("/private", requirePlatformAuth, (_req, res) => res.sendStatus(204));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/private`, {
      headers: { cookie: `crm_platform_access=${token}` },
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json() as { error?: string }).error, "ACCESS_TOKEN_EXPIRED");
  } finally {
    Date.now = realNow;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

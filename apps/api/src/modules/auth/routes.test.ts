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
const { authRouter } = await import("./routes.js");
const { requireAuth } = await import("../../middleware/require-auth.js");
const { platformRouter } = await import("../platform/routes.js");

const app = () => {
  const value = express();
  value.use(express.json());
  value.use(cookieParser());
  value.use("/api/auth", authRouter);
  return value;
};

test("auth public endpoints validate input without calling external services", async () => {
  const server = app().listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/auth`;
    for (const [path, body] of [
      ["/login", { email: "invalid", password: "" }],
      ["/accept-invite", {}],
      ["/reset-password", {}],
      ["/mfa/confirm", {}],
      ["/mfa/disable", {}],
    ] as const) {
      const response = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, path === "/mfa/confirm" || path === "/mfa/disable" ? 401 : 400, path);
    }
    const reset = await fetch(`${base}/forgot-password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "invalid" }),
    });
    assert.equal(reset.status, 202);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("auth protected endpoints require a session", async () => {
  const server = app().listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/auth`;
    for (const [method, path] of [
      ["POST", "/invite"], ["GET", "/me"], ["POST", "/set-password"], ["POST", "/change-password"], ["POST", "/mfa/setup"],
      ["GET", "/mfa"], ["GET", "/sessions"], ["DELETE", "/sessions"],
      ["DELETE", "/sessions/family-a"],
    ] as const) {
      const response = await fetch(`${base}${path}`, { method });
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("one-minute expired access token is distinguishable for silent refresh", async () => {
  const realNow = Date.now;
  let currentTime = realNow();
  Date.now = () => currentTime;
  const token = jwt.sign({
    userId: "user-a",
    organizationId: "org-a",
    role: "employee",
    sessionId: "family-a",
    purpose: "crm-access",
  }, process.env.JWT_ACCESS_SECRET!, {
    algorithm: "HS256",
    expiresIn: "1m",
    issuer: "crm-api",
    audience: "crm-web",
  });
  currentTime += 60_001;

  const app = express();
  app.use(cookieParser());
  app.get("/private", (req, res, next) => requireAuth(req, res, next), (_req, res) => res.sendStatus(204));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/private`, {
      headers: { cookie: `crm_access=${token}` },
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json() as { error?: string }).error, "ACCESS_TOKEN_EXPIRED");
  } finally {
    Date.now = realNow;
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

// Keep this test last: it uses up the sign-in limit for this process.
for (const [name, path, router] of [
  ["organization", "/api/auth", authRouter],
  ["platform", "/api/platform/auth", platformRouter],
] as const) {
  test(`${name} session refresh has its own rate limit and sign-in stays limited to 10`, async () => {
    const value = express();
    value.use(express.json());
    value.use(cookieParser());
    value.use(name === "platform" ? "/api/platform" : "/api/auth", router);
    const server = value.listen(0);
    try {
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const base = `http://127.0.0.1:${address.port}${path}`;
      const refresh = () => fetch(`${base}/refresh`, { method: "POST" });
      const login = () => fetch(`${base}/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "invalid", password: "" }),
      });

      for (let call = 1; call <= 25; call += 1) {
        const response = await refresh();
        assert.equal(response.status, 401, `refresh call ${call}`);
        assert.equal(response.headers.get("ratelimit-limit"), "300");
        assert.equal((await response.json() as { error?: string }).error, "INVALID_SESSION");
      }

      const first = await login();
      assert.equal(first.status, 400, "refresh calls must not use up the sign-in limit");
      assert.equal(first.headers.get("ratelimit-limit"), "10");
      let last = first;
      for (let call = 2; call <= 11; call += 1) last = await login();
      assert.equal(last.status, 429, "sign-in is still limited");

      assert.equal((await refresh()).status, 401, "a sign-in limit must not block refresh");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
}

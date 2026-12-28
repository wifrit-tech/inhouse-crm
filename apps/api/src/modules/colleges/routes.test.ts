import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";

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

const { collegeRouter } = await import("./routes.js");

test("college reads and writes require an authenticated tenant", async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/organization/colleges", collegeRouter);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/organization/colleges`;
    for (const [path, method] of [
      ["", "GET"],
      ["", "POST"],
      ["/college-a", "PATCH"],
      ["/college-a/employees/employee-a", "POST"],
      ["/college-a/employees/employee-a", "DELETE"],
    ] as const) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: method === "POST" || method === "PATCH" ? "{}" : undefined,
      });
      assert.equal(response.status, 401, `${method} ${path} should require authentication`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

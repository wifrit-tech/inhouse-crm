import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";

process.env.DATABASE_URL ??= "postgresql://crm_app:test@127.0.0.1:5432/crm_permissions_test";
process.env.JWT_ACCESS_SECRET ??= "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-with-at-least-32-characters";
process.env.JWT_PLATFORM_ACCESS_SECRET ??= "test-platform-access-secret-with-at-least-32-characters";
process.env.WEB_ORIGIN ??= "http://localhost:3000";

const { admissionRouter, accountPaymentRouter } = await import("./routes.js");

test("admission application access requires an authenticated employee", async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/organization/admissions", admissionRouter);
  app.use("/api/organization/payments", accountPaymentRouter);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    for (const path of [
      "/api/organization/admissions/applications/app-a",
      "/api/organization/admissions/overview",
      "/api/organization/payments/payment-a/verify",
    ]) {
      const response = await fetch(`${base}${path}`, path.endsWith("/verify") ? { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision: "VERIFIED" }) } : undefined);
      assert.equal(response.status, 401, path);
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

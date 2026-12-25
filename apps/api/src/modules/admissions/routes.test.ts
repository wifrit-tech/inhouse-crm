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

test("application update routes accept students:write and preserve applications:manage", () => {
  const paths = [
    "/applications/:applicationId/status",
    "/applications/:applicationId/exam",
    "/applications/:applicationId/invitation",
    "/applications/:applicationId/invitation/file",
    "/applications/:applicationId/visa",
    "/applications/:applicationId/visa/file",
    "/applications/:applicationId/letter",
    "/students/:studentId/flight-ticket",
    "/students/:studentId/flight-ticket/file",
    "/applications/:applicationId/documents/:documentId/review",
  ];
  for (const path of paths) {
    const route = admissionRouter.stack.find((layer: any) => layer.route?.path === path)?.route;
    assert.ok(route, path);
    assert.ok(
      route.stack.some((handler: any) =>
        Array.isArray(handler.handle.permission)
          ? handler.handle.permission.includes("applications:manage") &&
            handler.handle.permission.includes("students:write")
          : false,
      ),
      path,
    );
  }
  for (const path of [
    "/applications/:applicationId/status",
    "/applications/:applicationId/exam",
    "/applications/:applicationId/invitation",
  ]) {
    const route = admissionRouter.stack.find((layer: any) => layer.route?.path === path)?.route;
    assert.ok(route, path);
    assert.ok(route.stack.some((handler: any) =>
      Array.isArray(handler.handle.permission) &&
      handler.handle.permission.includes("students:write"),
    ), path);
  }
  const flightFileRoute = admissionRouter.stack.find((layer: any) => layer.route?.path === "/students/:studentId/flight-ticket/file")?.route;
  assert.ok(flightFileRoute);
  assert.ok(flightFileRoute.stack.some((handler: any) =>
    Array.isArray(handler.handle.permission) &&
    handler.handle.permission.includes("students:write"),
  ));
});

test("assignment management remains restricted to applications:manage", () => {
  for (const path of [
    "/applications/:applicationId/assignment",
    "/applications/:applicationId/assignees",
    "/applications/:applicationId/withdraw-and-replace",
  ]) {
    const route = admissionRouter.stack.find((layer: any) => layer.route?.path === path)?.route;
    assert.ok(route, path);
    assert.ok(
      route.stack.some((handler: any) => handler.handle.permission === "applications:manage"),
      path,
    );
  }
});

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

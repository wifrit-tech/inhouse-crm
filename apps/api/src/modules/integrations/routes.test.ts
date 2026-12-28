import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import express from "express";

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
process.env.INTEGRATION_MOCK_SECRET = "test-integration-mock-secret-at-least-32";
const { createIntegrationWebhookRouter, createIntegrationMockToken } = await import("./routes.js");

const secret = "route-test-secret-with-more-than-32-bytes";

test("Meta POST rate limits after 300 requests and stops before signature handler", async () => {
  const appSecret = "meta-route-test-secret";
  const rawBody = JSON.stringify({
    object: "page",
    entry: [{ changes: [{ field: "leadgen", value: { page_id: "page-a", leadgen_id: "lead-a" } }] }],
  });
  const signature = `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
  let persisted = 0;
  const app = express();
  app.use("/api/webhooks", createIntegrationWebhookRouter({
    environment: "test",
    metaAppSecret: appSecret,
    persistMetaEvent: async () => {
      persisted += 1;
      return { status: "CREATED" } as never;
    },
  }));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/api/webhooks/meta`;
    const send = () => fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hub-signature-256": signature },
      body: rawBody,
    });

    const underLimit = await send();
    assert.equal(underLimit.status, 200);

    let accepted = 0;
    let limited = 0;
    for (let request = 0; request < 300; request += 1) {
      const response = await send();
      if (response.status === 200) accepted += 1;
      if (response.status === 429) limited += 1;
    }
    assert.equal(accepted, 299);
    assert.equal(limited, 1);
    assert.equal(persisted, 300);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("Meta handshake accepts the configured token and rejects invalid tokens", async () => {
  const app = express();
  app.use("/api/webhooks", createIntegrationWebhookRouter({ environment: "test", metaVerifyToken: "verify-test", mockSecret: secret }));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/webhooks/meta?hub.mode=subscribe&hub.challenge=challenge`;
    const accepted = await fetch(`${base}&hub.verify_token=verify-test`);
    assert.equal(accepted.status, 200);
    assert.equal(await accepted.text(), "challenge");
    const denied = await fetch(`${base}&hub.verify_token=wrong`);
    assert.equal(denied.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("mock webhook validates payload and signed connection binding without network access", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/webhooks", createIntegrationWebhookRouter({ environment: "test", mockSecret: secret, ingest: async () => ({ status: "CREATED", leadId: "lead-a" }) as never }));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/api/webhooks/mock/lead`;
    const invalid = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(invalid.status, 400);
    const payload = { connectionId: "connection-a", platform: "META", externalLeadId: "ext-a", name: "A Person", phone: "+919876543210" };
    const token = createIntegrationMockToken({ organizationId: "org-a", connectionId: "connection-b", expiresAt: Date.now() + 60_000 }, secret);
    const denied = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-integration-mock-token": token }, body: JSON.stringify(payload) });
    assert.equal(denied.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("Google lead webhook bounds and safely parses JSON without contacting Google", async () => {
  const googleKey = "google-key-for-parser-test";
  const app = express();
  app.use("/api/webhooks", createIntegrationWebhookRouter({
    environment: "test",
    googleLead: {
      findConnection: async () => ({
        id: "google-connection",
        organizationId: "org-a",
        workspaceType: "SAAS",
        active: true,
        secretEncrypted: "encrypted-google-key",
      }),
      decrypt: () => googleKey,
      ingest: async () => ({ status: "CREATED", leadId: "lead-a" }) as never,
      logStatus: () => {},
    },
  }));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/api/webhooks/google-leads`;
    const malformed = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { success: false });

    const oversized = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ padding: "x".repeat(40_000) }),
    });
    assert.equal(oversized.status, 413);
    assert.deepEqual(await oversized.json(), { success: false });

    const valid = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        lead_id: "lead-a",
        form_id: "form-a",
        google_key: googleKey,
        user_column_data: [
          { column_id: "FULL_NAME", string_value: "Sample Lead" },
          { column_id: "EMAIL", string_value: "sample@example.test" },
        ],
      }),
    });
    assert.equal(valid.status, 200);
    assert.deepEqual(await valid.json(), { success: true });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()),
    );
  }
});

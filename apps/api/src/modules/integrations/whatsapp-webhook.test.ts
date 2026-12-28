import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import express from "express";

process.env.DATABASE_URL = "postgresql://crm_app:test@127.0.0.1:5432/crm_permissions_test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-with-at-least-32-characters";
process.env.JWT_PLATFORM_ACCESS_SECRET = "test-platform-access-secret-with-32-characters";
process.env.MFA_ENCRYPTION_KEY = "test-mfa-encryption-secret-32-characters";
process.env.WEB_ORIGIN = "http://localhost:3000";
process.env.SMTP_HOST = "localhost";
process.env.SMTP_PORT = "1025";
process.env.SMTP_SECURE = "false";
process.env.SMTP_USER = "test@example.test";
process.env.SMTP_PASS = "test";
process.env.SMTP_SENDER_EMAIL = "test@example.test";
process.env.SMTP_SENDER_NAME = "CRM Test";
process.env.INTEGRATION_MOCK_SECRET = "test-integration-mock-secret-at-least-32";

const { createIntegrationWebhookRouter, isIntegrationWebhookCsrfExempt } =
  await import("./routes.js");
const { findWhatsAppConnection } = await import("./whatsapp-webhook.js");

const appSecret = "whatsapp-test-app-secret";
const connection = {
  id: "whatsapp-connection",
  organizationId: "org-a",
  workspaceType: "SAAS",
  defaultOwnerId: "owner-a",
  active: true,
};

const payload = (messages: unknown[], overrides: Record<string, unknown> = {}) => ({
  object: "whatsapp_business_account",
  ...overrides,
  entry: [{
    changes: [{
      field: "messages",
      value: {
        metadata: { phone_number_id: "phone-number-a" },
        contacts: [{ wa_id: "919876543210", profile: { name: "Sample Contact" } }],
        messages,
      },
    }],
  }],
});

const signedRequest = (
  url: string,
  body: string,
  secret = appSecret,
) => fetch(url, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
  },
  body,
});

const withRouter = async (
  options: Parameters<typeof createIntegrationWebhookRouter>[0],
  run: (baseUrl: string) => Promise<void>,
) => {
  const app = express();
  app.use("/api/webhooks", createIntegrationWebhookRouter(options));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run(`http://127.0.0.1:${address.port}/api/webhooks`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()),
    );
  }
};

test("WhatsApp handshake verifies token and CSRF exemption is exact POST only", async () => {
  assert.equal(isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/whatsapp"), true);
  assert.equal(isIntegrationWebhookCsrfExempt("GET", "/api/webhooks/whatsapp"), false);
  assert.equal(isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/whatsapp/extra"), false);

  await withRouter({ environment: "test", whatsappVerifyToken: "verify-test" }, async (base) => {
    const path = `${base}/whatsapp?hub.mode=subscribe&hub.challenge=challenge`;
    const accepted = await fetch(`${path}&hub.verify_token=verify-test`);
    assert.equal(accepted.status, 200);
    assert.equal(accepted.headers.get("content-type")?.startsWith("text/plain"), true);
    assert.equal(await accepted.text(), "challenge");
    const denied = await fetch(`${path}&hub.verify_token=wrong`);
    assert.equal(denied.status, 403);
  });
});

test("signed WhatsApp referrals ingest messages, store safe notes, and ignore spoofed tenant fields", async () => {
  const ingested: Array<Record<string, unknown>> = [];
  const notes: Array<{ actor: unknown; leadId: string; content: string }> = [];
  const logs: unknown[][] = [];
  await withRouter({
    environment: "test",
    whatsappAppSecret: appSecret,
    whatsappLead: {
      findConnection: async (phoneNumberId) => {
        assert.equal(phoneNumberId, "phone-number-a");
        return connection;
      },
      ingest: async (connectionRef, normalized) => {
        assert.deepEqual(connectionRef, {
          id: connection.id,
          organizationId: connection.organizationId,
          workspaceType: connection.workspaceType,
        });
        ingested.push(normalized as Record<string, unknown>);
        return { status: "CREATED", leadId: `lead-${ingested.length}` } as never;
      },
      addNote: async (actor, leadId, input) => {
        notes.push({ actor, leadId, content: input.content });
        return {} as never;
      },
      logStatus: (...args) => logs.push(args),
    },
  }, async (base) => {
    const rawBody = JSON.stringify(payload([
      {
        id: "message-a",
        from: "09876543210",
        type: "text",
        text: { body: `Hello\u0000 there${"x".repeat(3_000)}` },
        referral: { ad_id: "ad-123", source_type: "ad" },
      },
      {
        id: "message-b",
        from: "919876543210",
        referral: { ad_id: 123456 },
      },
    ], {
      organizationId: "spoofed-org",
      externalAccountId: "spoofed-account",
    }));
    const response = await signedRequest(`${base}/whatsapp`, rawBody);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true });
  });

  assert.equal(ingested.length, 2);
  assert.deepEqual(ingested[0], {
    platform: "WHATSAPP",
    externalLeadId: "message-a",
    name: "Sample Contact",
    phone: "919876543210",
    campaign: "whatsapp:ad-123",
  });
  assert.equal(ingested[1]?.externalLeadId, "message-b");
  assert.equal(ingested[1]?.campaign, "whatsapp:123456");
  assert.equal(notes.length, 1);
  assert.equal(notes[0]?.content.startsWith("Hello there"), true);
  assert.equal(notes[0]?.content.length, 2_000);
  assert.deepEqual(notes[0]?.actor, {
    organizationId: "org-a",
    userId: "owner-a",
    workspaceType: "SAAS",
    scope: "ALL",
  });
  assert.equal(JSON.stringify(logs).includes("Hello"), false);
  assert.equal(JSON.stringify(logs).includes("message-a"), false);
  assert.equal(JSON.stringify(logs).includes("phone-number-a"), false);
  assert.equal(JSON.stringify(logs).includes(appSecret), false);
});

test("WhatsApp signature failure is 401 and never ingests", async () => {
  let ingests = 0;
  await withRouter({
    environment: "test",
    whatsappAppSecret: appSecret,
    whatsappLead: {
      findConnection: async () => connection,
      ingest: async () => {
        ingests += 1;
        return { status: "CREATED", leadId: "lead-a" } as never;
      },
    },
  }, async (base) => {
    const response = await signedRequest(
      `${base}/whatsapp`,
      JSON.stringify(payload([{ id: "message-a", from: "919876543210", referral: {} }])),
      "wrong-app-secret",
    );
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { success: false });
  });
  assert.equal(ingests, 0);
});

test("unknown and inactive WhatsApp connections are acknowledged without ingestion", async () => {
  for (const findConnection of [
    async () => null,
    async () => ({ ...connection, active: false }),
  ]) {
    let ingests = 0;
    await withRouter({
      environment: "test",
      whatsappAppSecret: appSecret,
      whatsappLead: {
        findConnection,
        ingest: async () => {
          ingests += 1;
          return { status: "CREATED", leadId: "lead-a" } as never;
        },
      },
    }, async (base) => {
      const response = await signedRequest(
        `${base}/whatsapp`,
        JSON.stringify(payload([{ id: "message-a", from: "919876543210", referral: {} }])),
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { success: true });
    });
    assert.equal(ingests, 0);
  }
});

test("WhatsApp messages without referrals and rejected contacts are acknowledged without notes", async () => {
  const mapped: Array<Record<string, unknown>> = [];
  let notes = 0;
  await withRouter({
    environment: "test",
    whatsappAppSecret: appSecret,
    whatsappLead: {
      findConnection: async () => connection,
      ingest: async (_connection, normalized) => {
        const lead = normalized as Record<string, unknown>;
        mapped.push(lead);
        return lead.phone === undefined || lead.phone === "123"
          ? { status: "REJECTED_INVALID" }
          : { status: "CREATED", leadId: "lead-a" };
      },
      addNote: async () => {
        notes += 1;
        return {} as never;
      },
    },
  }, async (base) => {
    const noReferral = await signedRequest(
      `${base}/whatsapp`,
      JSON.stringify(payload([{ id: "message-no-referral", from: "919876543210" }])),
    );
    assert.equal(noReferral.status, 200);

    const missingPhone = await signedRequest(
      `${base}/whatsapp`,
      JSON.stringify(payload([{ id: "message-missing-phone", referral: {}, text: { body: "No phone" } }])),
    );
    assert.equal(missingPhone.status, 200);

    const invalidPhone = await signedRequest(
      `${base}/whatsapp`,
      JSON.stringify(payload([{ id: "message-invalid-phone", from: "123", referral: {}, text: { body: "Invalid phone" } }])),
    );
    assert.equal(invalidPhone.status, 200);
  });
  assert.equal(mapped.length, 2);
  assert.equal(mapped[0]?.phone, undefined);
  assert.equal(mapped[1]?.phone, "123");
  assert.equal(notes, 0);
});

test("duplicate WhatsApp message IDs are idempotent and malformed payloads return 400", async () => {
  const seen = new Set<string>();
  let notes = 0;
  await withRouter({
    environment: "test",
    whatsappAppSecret: appSecret,
    whatsappLead: {
      findConnection: async () => connection,
      ingest: async (_connection, normalized) => {
        const id = (normalized as { externalLeadId: string }).externalLeadId;
        if (seen.has(id)) return { status: "IGNORED_DUPLICATE_EVENT" };
        seen.add(id);
        return { status: "CREATED", leadId: "lead-a" };
      },
      addNote: async () => {
        notes += 1;
        return {} as never;
      },
    },
  }, async (base) => {
    const body = JSON.stringify(payload([
      { id: "duplicate-message", from: "919876543210", referral: {}, text: { body: "Note once" } },
      { id: "duplicate-message", from: "919876543210", referral: {}, text: { body: "Note once" } },
    ]));
    const first = await signedRequest(`${base}/whatsapp`, body);
    const second = await signedRequest(`${base}/whatsapp`, body);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);

    const malformed = await signedRequest(`${base}/whatsapp`, "{");
    assert.equal(malformed.status, 400);
    const invalidSchema = await signedRequest(`${base}/whatsapp`, JSON.stringify({ object: 42 }));
    assert.equal(invalidSchema.status, 400);
  });
  assert.equal(seen.size, 1);
  assert.equal(notes, 1);
});

test("WhatsApp tenant resolver searches each organization only in its tenant context", async () => {
  const visited: string[] = [];
  const transaction = (async (organizationId: string, query: (tx: never) => Promise<unknown>) => {
    visited.push(organizationId);
    const tx = {
      integrationConnection: {
        findFirst: async ({ where }: { where: { platform: string; externalAccountId: string } }) => {
          assert.deepEqual(where, { platform: "WHATSAPP", externalAccountId: "phone-number-b" });
          return organizationId === "org-b"
            ? { ...connection, organizationId, organization: { workspaceType: "SAAS" } }
            : null;
        },
      },
    };
    return query(tx as never);
  }) as never;
  const result = await findWhatsAppConnection(
    "phone-number-b",
    transaction,
    async () => ["org-a", "org-b"],
  );
  assert.deepEqual(visited, ["org-a", "org-b"]);
  assert.equal(result?.organizationId, "org-b");
});

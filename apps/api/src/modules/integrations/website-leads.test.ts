import assert from "node:assert/strict";
import test from "node:test";
import type { RequestHandler } from "express";
import {
  createWebsiteLeadWebhookHandler,
  findWebsiteConnection,
  type WebsiteWebhookOptions,
} from "./website-leads.js";
import { isIntegrationWebhookCsrfExempt } from "./routes.js";

const key = "website-secret-for-tests";
const connection = { id: "website-a", organizationId: "org-a", workspaceType: "SAAS", active: true, secretEncrypted: "encrypted" };
const invoke = async (handler: RequestHandler, body: unknown, header = key) =>
  new Promise<{ status: number; body: unknown }>((resolve) => {
    const response = {
      statusCode: 200,
      status(status: number) { this.statusCode = status; return this; },
      json(value: unknown) { resolve({ status: this.statusCode, body: value }); return this; },
    };
    handler({ body, get: (name: string) => name === "X-Webhook-Key" ? header : undefined } as never,
      response as never, (() => {}) as never);
  });

const makeHandler = (overrides: Partial<WebsiteWebhookOptions> = {}) =>
  createWebsiteLeadWebhookHandler({
    findConnection: async () => connection,
    decrypt: () => key,
    logStatus: () => {},
    ...overrides,
  });

test("website webhook ingests ADS leads and ignores spoofed tenant fields", async () => {
  let captured: { connection: unknown; lead: unknown } | undefined;
  const result = await invoke(makeHandler({
    ingest: async (connectionRef, lead) => { captured = { connection: connectionRef, lead }; return { status: "CREATED", leadId: "lead-a" }; },
  }), { site_id: "site-a", external_lead_id: "external-a", email: "a@example.test", organizationId: "spoof", platform: "META" });
  assert.deepEqual(result, { status: 200, body: { success: true } });
  assert.equal((captured?.connection as { organizationId: string }).organizationId, "org-a");
  assert.equal((captured?.lead as { platform: string }).platform, "WEBSITE");
  assert.equal((captured?.lead as { campaign: string }).campaign, "website:direct");
});

test("website auth failures use one generic response", async () => {
  const unknown = await invoke(makeHandler({ findConnection: async () => null }), { site_id: "unknown", email: "a@example.test" });
  const mismatched = await invoke(makeHandler(), { site_id: "site-a", email: "a@example.test" }, "wrong");
  assert.deepEqual(unknown, { status: 401, body: { success: false } });
  assert.deepEqual(mismatched, unknown);
});

test("website duplicates, invalid contacts, and invalid phone are acknowledged without creating leads", async () => {
  let calls = 0;
  const handler = makeHandler({ ingest: async (_connection, lead) => {
    calls += 1;
    const contact = lead as { phone?: string; email?: string };
    return contact.phone || contact.email
      ? { status: "IGNORED_DUPLICATE_EVENT" }
      : { status: "REJECTED_INVALID" };
  } });
  const duplicateBody = { site_id: "site-a", external_lead_id: "same-id", phone: "+91 98765 43210" };
  assert.equal((await invoke(handler, duplicateBody)).status, 200);
  assert.equal((await invoke(handler, { site_id: "site-a" })).status, 200);
  assert.equal((await invoke(handler, { site_id: "site-a", phone: "not-a-phone", email: "a@example.test" })).status, 200);
  assert.equal(calls, 3);
});

test("website logs contain only status and hashed identifiers", async () => {
  const logs: unknown[][] = [];
  await invoke(makeHandler({ logStatus: (...entry) => logs.push(entry) }), { site_id: "private-site", external_lead_id: "private-lead", email: "secret@example.test" });
  assert.equal(JSON.stringify(logs).includes("private"), false);
  assert.equal(JSON.stringify(logs).includes("secret@example.test"), false);
});

test("only exact website POST path is CSRF exempt", () => {
  assert.equal(isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/website-leads"), true);
  assert.equal(isIntegrationWebhookCsrfExempt("GET", "/api/webhooks/website-leads"), false);
  assert.equal(isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/website-leads/"), false);
  assert.equal(isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/website-leads/extra"), false);
});

test("website connection lookup stays inside each tenant transaction", async () => {
  const scoped: string[] = [];
  const found = await findWebsiteConnection(
    "site-b",
    (async (organizationId: string, callback: (tx: never) => Promise<unknown>) => {
      scoped.push(organizationId);
      if (organizationId !== "org-b") return null;
      return callback({ integrationConnection: { findFirst: async () => ({ ...connection, organizationId, organization: { workspaceType: "SAAS" } }) } } as never);
    }) as never,
    async () => ["org-a", "org-b"],
  );
  assert.deepEqual(scoped, ["org-a", "org-b"]);
  assert.equal(found?.organizationId, "org-b");
});

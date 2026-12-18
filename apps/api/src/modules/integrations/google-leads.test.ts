import assert from "node:assert/strict";
import test from "node:test";
import { createCrmLeadSchema } from "@crm/shared";
import type { RequestHandler } from "express";
import {
  createGoogleLeadWebhookHandler,
  findGoogleLeadConnection,
  googleKeyMatches,
  mapGoogleLead,
  type GoogleLeadConnection,
  type GoogleWebhookHandlerOptions,
} from "./google-leads.js";

const simulatorUrl = new URL("../../../scripts/simulate-google-lead.ts", import.meta.url);
const googleSimulator = await import(simulatorUrl.href);

const key = "google-key-never-log-test-value";
const connection: GoogleLeadConnection = {
  id: "google-connection-a",
  organizationId: "org-a",
  workspaceType: "SAAS",
  active: true,
  secretEncrypted: "encrypted-google-key",
};

const basePayload = (overrides: Record<string, unknown> = {}) => ({
  lead_id: "google-lead-a",
  form_id: "form-a",
  google_key: key,
  user_column_data: [
    { column_id: "FULL_NAME", string_value: "Sample Lead" },
    { column_id: "PHONE_NUMBER", string_value: "+91 98765 43210" },
    { column_id: "EMAIL", string_value: "sample@example.test" },
    { column_id: "custom-question", column_name: "Program", string_value: "Math" },
  ],
  ...overrides,
});

const invoke = async (handler: RequestHandler, body: unknown) =>
  new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const response = {
      status(status: number) {
        this.statusCode = status;
        return this;
      },
      statusCode: 200,
      json(jsonBody: unknown) {
        resolve({ status: this.statusCode, body: jsonBody });
        return this;
      },
    };
    handler(
      { body } as never,
      response as never,
      (error?: unknown) => error && reject(error),
    );
  });

const makeHandler = (options: {
  foundConnection?: GoogleLeadConnection | null;
  decrypt?: (encrypted: string) => string;
  ingest?: GoogleWebhookHandlerOptions["ingest"];
  logStatus?: GoogleWebhookHandlerOptions["logStatus"];
} = {}) => {
  const handlerOptions: GoogleWebhookHandlerOptions = {
    findConnection: async () => options.foundConnection === undefined ? connection : options.foundConnection,
    decrypt: options.decrypt ?? (() => key),
    ingest: options.ingest ?? (async () => ({ status: "REJECTED_INVALID" })),
    courseFieldKeys: ["custom-question", "program"],
    logStatus: options.logStatus ?? (() => {}),
  };
  return createGoogleLeadWebhookHandler(handlerOptions);
};

test("Google lead webhook authenticates by form, maps fields, ignores spoofed tenant fields, and logs hashes only", async () => {
  const logs: Parameters<NonNullable<GoogleWebhookHandlerOptions["logStatus"]>>[] = [];
  const ingested: Array<{ connection: unknown; lead: unknown }> = [];
  const handler = makeHandler({
    logStatus: (...entry) => logs.push(entry),
    ingest: async (connectionRef, lead) => {
      ingested.push({ connection: connectionRef, lead });
      return { status: "CREATED", leadId: "lead-created" };
    },
  });
  const payload = basePayload({
    form_id: 12345,
    campaign_id: 987,
    is_test: true,
    organizationId: "spoofed-org",
    externalAccountId: "spoofed-form",
    connectionId: "spoofed-connection",
  });
  const result = await invoke(handler, payload);

  assert.deepEqual(result, { status: 200, body: { success: true } });
  assert.deepEqual(ingested, [{
    connection: {
      id: connection.id,
      organizationId: connection.organizationId,
      workspaceType: connection.workspaceType,
    },
    lead: {
      platform: "GOOGLE",
      externalLeadId: "google-lead-a",
      name: "Sample Lead",
      phone: "919876543210",
      email: "sample@example.test",
      course: "Math",
      campaign: "google:987:GOOGLE_TEST",
    },
  }]);
  assert.ok(logs.every(([status]) => status === 200));
  const logged = JSON.stringify(logs);
  for (const privateValue of [key, "Sample Lead", "sample@example.test", "+91 98765 43210"])
    assert.equal(logged.includes(privateValue), false);
  assert.ok(logs[0]?.[1].length === 16 && logs[0]?.[2].length === 16);
  assert.equal(googleKeyMatches(key, key), true);
  assert.equal(googleKeyMatches(key, "wrong-google-key"), false);
});

test("unknown form, inactive connection, wrong key, and undecryptable secret share the same 401 body", async () => {
  const responses = await Promise.all([
    invoke(makeHandler({ foundConnection: null }), basePayload()),
    invoke(makeHandler({ foundConnection: { ...connection, active: false } }), basePayload()),
    invoke(makeHandler(), basePayload({ google_key: "wrong-key" })),
    invoke(makeHandler({ decrypt: () => { throw new Error("secret material"); } }), basePayload()),
  ]);
  assert.deepEqual(responses, responses.map(() => ({ status: 401, body: { success: false } })));
});

test("missing contacts and invalid Indian phone are acknowledged as invalid without creating a lead", async () => {
  let created = 0;
  const validationIngest = async (_connection: { id: string; organizationId: string }, lead: unknown) => {
    const input = lead as Record<string, unknown>;
    const valid = createCrmLeadSchema.safeParse({
      name: input.name,
      phone: input.phone,
      email: input.email,
      course: input.course,
      campaign: input.campaign,
      source: "ADS",
      purpose: "COURSE_ENQUIRY",
      status: "NEW",
    });
    if (!valid.success) return { status: "REJECTED_INVALID" } as const;
    created += 1;
    return { status: "CREATED", leadId: "lead-created" } as const;
  };
  const handler = makeHandler({ ingest: validationIngest });
  const missingContacts = await invoke(handler, basePayload({
    user_column_data: [{ column_id: "FULL_NAME", string_value: "No Contact" }],
  }));
  const invalidPhone = await invoke(handler, basePayload({
    user_column_data: [
      { column_id: "FULL_NAME", string_value: "Invalid Phone" },
      { column_id: "PHONE_NUMBER", string_value: "+1 555 555 0123" },
      { column_id: "EMAIL", string_value: "still-valid@example.test" },
    ],
  }));
  assert.deepEqual(missingContacts, { status: 200, body: { success: true } });
  assert.deepEqual(invalidPhone, { status: 200, body: { success: true } });
  assert.equal(created, 0);
});

test("custom course keys, first/last name, and test campaign marker map safely", () => {
  const parsed = {
    lead_id: "id",
    form_id: "form-a",
    google_key: key,
    is_test: true,
    campaign_id: "x".repeat(200),
    user_column_data: [
      { column_id: "FIRST_NAME", string_value: "Ada" },
      { column_id: "LAST_NAME", string_value: "Lovelace" },
      { column_id: "EMAIL", string_value: "ada@example.test" },
      { column_id: "question-1", column_name: "What course?", string_value: "Analytical Engine" },
    ],
  };
  const mapped = mapGoogleLead(parsed, ["What course?"]);
  assert.equal(mapped.name, "Ada Lovelace");
  assert.equal(mapped.course, "Analytical Engine");
  assert.equal(mapped.campaign?.length, 160);
  assert.ok(mapped.campaign?.endsWith(":GOOGLE_TEST"));
});

test("connection resolver searches by form ID inside each tenant context", async () => {
  const tenantCalls: string[] = [];
  const rows = [
    { ...connection, organizationId: "org-b", id: "google-connection-b" },
  ];
  const runTenant = (async <T>(organizationId: string, callback: (tx: never) => Promise<T>) => {
    tenantCalls.push(organizationId);
    const tx = {
      integrationConnection: {
        findFirst: async ({ where }: { where: { platform: string; externalAccountId: string } }) => {
          assert.equal(where.platform, "GOOGLE");
          const row = rows.find((candidate) => candidate.organizationId === organizationId && candidate.organizationId === "org-b" && where.externalAccountId === "form-a");
          return row ? { ...row, organization: { workspaceType: row.workspaceType } } : null;
        },
      },
    };
    return callback(tx as never);
  }) as unknown as Parameters<typeof findGoogleLeadConnection>[1];
  const found = await findGoogleLeadConnection(
    "form-a",
    runTenant,
    async () => ["org-a", "org-b"],
  );
  assert.equal(found?.organizationId, "org-b");
  assert.deepEqual(tenantCalls, ["org-a", "org-b"]);
});

test("Google simulator is development-only and builds a synthetic payload without logging its key", () => {
  assert.throws(
    () => googleSimulator.assertGoogleLeadSimulationAllowed("production"),
    /GOOGLE_LEAD_SIMULATION_DISABLED_IN_PRODUCTION/,
  );
  const payload = googleSimulator.buildGoogleLeadSimulationPayload("form-test", key, "sim-123456789");
  assert.equal(payload.form_id, "form-test");
  assert.equal(payload.google_key === key, true);
  assert.equal(payload.is_test, true);
  const phone = payload.user_column_data.find(({ column_id }: { column_id: string }) => column_id === "PHONE_NUMBER")?.string_value;
  assert.match(String(phone), /^\+919\d{9}$/);
});

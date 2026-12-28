import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import test from "node:test";
import express, { type RequestHandler } from "express";

process.env.DATABASE_URL ??=
  "postgresql://crm_app:test@127.0.0.1:5432/crm_permissions_test";
process.env.JWT_ACCESS_SECRET ??=
  "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET ??=
  "test-refresh-secret-with-at-least-32-characters";
process.env.JWT_PLATFORM_ACCESS_SECRET ??=
  "test-platform-access-secret-with-at-least-32-characters";
process.env.MFA_CHALLENGE_SECRET ??= "test-mfa-challenge-secret-32-characters";
process.env.MFA_ENCRYPTION_KEY ??= "test-mfa-encryption-secret-32-characters";
process.env.WEB_ORIGIN ??= "http://localhost:3000";
process.env.SMTP_HOST ??= "localhost";
process.env.SMTP_PORT ??= "1025";
process.env.SMTP_SECURE ??= "false";
process.env.SMTP_USER ??= "test@example.test";
process.env.SMTP_PASS ??= "test";
process.env.SMTP_SENDER_EMAIL ??= "test@example.test";
process.env.SMTP_SENDER_NAME ??= "CRM Test";
process.env.INTEGRATION_MOCK_SECRET ??=
  "test-integration-mock-secret-at-least-32";

const { ingestExternalLead, ingestExternalLeadInTransaction } =
  await import("./ingestion.js");
const { buildExternalLeadKey } = await import("./external-lead-key.js");
const { envSchema, META_GRAPH_FETCH_TIMEOUT_MS } = await import("../../lib/tokens.js");
const { startMetaWebhookWorker } = await import("./meta-webhook-worker.js");
type WorkerTimerApi = import("./meta-webhook-worker.js").WorkerTimerApi;
const { mockExternalLeadSchema, normalizedExternalLeadSchema } =
  await import("./schemas.js");
const {
  assertIntegrationSeedAllowed,
  IntegrationSeedError,
  parseIntegrationSeedInput,
  seedIntegrationConnection,
} = await import("./integration-seed.js");
const { Prisma } = await import("../../generated/prisma/client.js");
const { tenantTransaction } = await import("../../lib/prisma.js");
const { decryptSecret } = await import("../../lib/mfa.js");
const { encryptIntegrationCredentials } = await import("./credentials.js");
const {
  createIntegrationMockToken,
  createIntegrationWebhookRouter,
  isMockWebhookCsrfExempt,
  isIntegrationWebhookCsrfExempt,
  createMetaHandshakeHandler,
  createMetaWebhookHandler,
} = await import("./routes.js");
const {
  mapMetaGraphLead,
  createMetaGraphClient,
  persistMetaWebhookEvent,
  preserveMetaNumericIds,
  verifyMetaHandshakeToken,
  verifyMetaWebhookSignature,
} = await import("./meta-webhook.js");
const {
  processClaimedMetaEvent,
} = await import("./meta-webhook-worker.js");

const connection = {
  id: "connection-a",
  organizationId: "org-a",
  platform: "META",
  externalAccountId: "provider-account-a",
  defaultOwnerId: "owner-a",
  defaultAssignedToId: "assignee-a",
  defaultBranchId: null,
  active: true,
  organization: { workspaceType: "SAAS" },
};

const event = (overrides: Record<string, unknown> = {}) => ({
  platform: "META",
  externalLeadId: "external-lead-1",
  name: "Ada Example",
  phone: "+919876543210",
  email: "ADA@example.test",
  ...overrides,
});

const makeTx = (
  initialLeads: Array<Record<string, unknown>> = [],
  connections: Array<Record<string, unknown>> = [connection],
  initialReferences: Array<Record<string, unknown>> = [],
  errors: { externalReferenceCreate?: Error; leadCreate?: Error } = {},
) => {
  const leads = [...initialLeads];
  const references = [...initialReferences];
  const activities: Array<Record<string, unknown>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const followUps: Array<Record<string, unknown>> = [];
  let nextId = 0;
  const tx = {
    integrationConnection: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        connections.find(
          (candidate) =>
            candidate.id === where.id &&
            candidate.organizationId === where.organizationId &&
            candidate.active === where.active,
        ) ?? null,
    },
    externalLeadReference: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        references.find(
          (ref) =>
            ref.organizationId === where.organizationId &&
            ref.platform === where.platform &&
            ref.externalLeadId === where.externalLeadId,
        ) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (errors.externalReferenceCreate)
          throw errors.externalReferenceCreate;
        const ref = { id: `ref-${++nextId}`, ...data };
        references.push(ref);
        return ref;
      },
    },
    user: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        connections.some(
          (candidate) =>
            where.organizationId === candidate.organizationId &&
            [candidate.defaultOwnerId, candidate.defaultAssignedToId].includes(
              where.id,
            ),
        )
          ? { id: where.id }
          : null,
      findMany: async () => [],
    },
    notification: {
      createMany: async () => ({ count: 0 }),
    },
    lead: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        const alternatives = where.OR as Array<Record<string, unknown>>;
        return leads
          .filter(
            (lead) =>
              lead.organizationId === where.organizationId &&
              (!alternatives ||
                alternatives.some((filter) =>
                  Object.entries(filter).every(
                    ([key, value]) => lead[key] === value,
                  ),
                )),
          )
          .slice(0, Number(where.take ?? 100))
          .map(({ id }) => ({ id }));
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const alternatives = where.OR as Array<Record<string, unknown>>;
        return (
          leads.find(
            (lead) =>
              lead.organizationId === where.organizationId &&
              alternatives?.some((filter) =>
                Object.entries(filter).every(
                  ([key, value]) => lead[key] === value,
                ),
              ),
          ) ?? null
        );
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (errors.leadCreate) throw errors.leadCreate;
        const lead = { id: `lead-${++nextId}`, ...data };
        leads.push(lead);
        return lead;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id_organizationId: { id: string; organizationId: string } };
        data: Record<string, unknown>;
      }) => {
        const lead = leads.find(
          (candidate) =>
            candidate.id === where.id_organizationId.id &&
            candidate.organizationId === where.id_organizationId.organizationId,
        )!;
        Object.assign(lead, data);
        return lead;
      },
    },
    branch: {
      findFirst: async () => null,
    },
    leadFollowUp: {
      findFirst: async ({
        where,
        select,
      }: {
        where: Record<string, unknown>;
        select?: Record<string, boolean>;
      }) => {
        const found = followUps.find(
          (item) =>
            item.organizationId === where.organizationId &&
            item.leadId === where.leadId &&
            item.status === where.status,
        );
        if (!found) return null;
        return select ? { scheduledAt: found.scheduledAt } : found;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const followUp = {
          id: `follow-up-${++nextId}`,
          ...data,
          lead: leads.find((lead) => lead.id === data.leadId),
          employee: null,
          createdBy: null,
        };
        followUps.push(followUp);
        return followUp;
      },
    },
    leadActivity: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        activities.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        audits.push(data);
        return data;
      },
    },
  };
  return {
    tx: tx as never,
    leads,
    references,
    activities,
    audits,
    followUps,
  };
};

const p2002 = (target: string | string[]) =>
  new Prisma.PrismaClientKnownRequestError("Unique constraint conflict", {
    code: "P2002",
    clientVersion: "test",
    meta: { target },
  });

const queuedTenantTransaction = (
  stores: Array<ReturnType<typeof makeTx>>,
): typeof tenantTransaction => {
  let index = 0;
  return async (_organizationId, callback) => {
    const store = stores[Math.min(index, stores.length - 1)];
    index += 1;
    if (!store) throw new Error("No transaction fixture available");
    return callback(store.tx);
  };
};

const seedRunner = (
  tx: unknown,
  onOrganization: (organizationId: string) => void = () => {},
): typeof tenantTransaction => {
  const runner = async <T>(
    organizationId: string,
    callback: (transaction: never) => Promise<T>,
  ) => {
    onOrganization(organizationId);
    return callback(tx as never);
  };
  return runner as unknown as typeof tenantTransaction;
};

const seedInput = {
  organizationId: "seed-org-a",
  platform: "META" as const,
  externalAccountId: "seed-account-a",
  defaultOwnerId: "seed-owner-a",
};

test("integration seed inputs accept CLI values and environment fallbacks", () => {
  const parsed = parseIntegrationSeedInput(
    ["--organizationId=org-cli", "--platform", "GOOGLE", "--secret", "seed-secret"],
    {
      SEED_INTEGRATION_ORGANIZATION_ID: "org-env",
      SEED_INTEGRATION_PLATFORM: "META",
      SEED_INTEGRATION_EXTERNAL_ACCOUNT_ID: "account-env",
      SEED_INTEGRATION_DEFAULT_OWNER_ID: "owner-env",
      SEED_INTEGRATION_ACCESS_TOKEN: "seed-access-token",
    },
  );
  assert.deepEqual(parsed, {
    organizationId: "org-cli",
    platform: "GOOGLE",
    externalAccountId: "account-env",
    defaultOwnerId: "owner-env",
    secret: "seed-secret",
    accessToken: "seed-access-token",
  });
});

test("integration seed accepts WEBSITE connections", () => {
  const parsed = parseIntegrationSeedInput(
    ["--organizationId=org-site", "--platform=WEBSITE", "--externalAccountId=site-a", "--defaultOwnerId=owner-a", "--secret=site-key"],
    {},
  );
  assert.equal(parsed.platform, "WEBSITE");
});

test("integration seed refuses production before database work", () => {
  assert.throws(
    () => assertIntegrationSeedAllowed("production"),
    (error: unknown) =>
      error instanceof IntegrationSeedError &&
      error.code === "INTEGRATION_SEED_DISABLED_IN_PRODUCTION",
  );
  assert.doesNotThrow(() => assertIntegrationSeedAllowed("development"));
});

test("integration seed creates in the tenant transaction and encrypts credentials", async () => {
  let created: Record<string, unknown> | undefined;
  let transactionOrganization: string | undefined;
  const tx = {
    integrationConnection: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        created = data;
        return { id: "seed-connection" };
      },
      update: async () => assert.fail("Unexpected update"),
    },
  };
  const result = await seedIntegrationConnection(
    { ...seedInput, secret: "do-not-print-secret", accessToken: "do-not-print-token" },
    seedRunner(tx, (organizationId) => {
      transactionOrganization = organizationId;
    }),
    (credentials) => ({
      ...(credentials.secret !== undefined
        ? { secretEncrypted: `encrypted:${credentials.secret}` }
        : {}),
      ...(credentials.accessToken !== undefined
        ? { accessTokenEncrypted: `encrypted:${credentials.accessToken}` }
        : {}),
    }),
  );
  assert.equal(result, "created");
  assert.equal(transactionOrganization, seedInput.organizationId);
  assert.equal(created?.secretEncrypted, "encrypted:do-not-print-secret");
  assert.equal(created?.accessTokenEncrypted, "encrypted:do-not-print-token");
  assert.equal("secret" in (created ?? {}), false);
  assert.equal("accessToken" in (created ?? {}), false);
});

test("integration seed updates only same-organization connections", async () => {
  let updateWhere: Record<string, unknown> | undefined;
  let updateData: Record<string, unknown> | undefined;
  const tx = {
    integrationConnection: {
      findUnique: async () => ({ id: "existing-connection", organizationId: seedInput.organizationId }),
      create: async () => assert.fail("Unexpected create"),
      update: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        updateWhere = where;
        updateData = data;
        return { id: "existing-connection" };
      },
    },
  };
  const result = await seedIntegrationConnection(
    seedInput,
    seedRunner(tx),
    () => ({}),
  );
  assert.equal(result, "updated");
  assert.deepEqual(updateWhere, {
    id_organizationId: {
      id: "existing-connection",
      organizationId: seedInput.organizationId,
    },
  });
  assert.equal(updateData?.defaultOwnerId, seedInput.defaultOwnerId);
  assert.equal(updateData?.active, true);
  assert.equal("defaultAssignedToId" in (updateData ?? {}), false);
  assert.equal("defaultBranchId" in (updateData ?? {}), false);
});

test("integration seed refuses a provider account owned by another organization", async () => {
  let updates = 0;
  const tx = {
    integrationConnection: {
      findUnique: async () => ({ id: "other-connection", organizationId: "other-org" }),
      create: async () => assert.fail("Unexpected create"),
      update: async () => {
        updates += 1;
        return {};
      },
    },
  };
  await assert.rejects(
    seedIntegrationConnection(seedInput, seedRunner(tx), () => ({})),
    (error: unknown) =>
      error instanceof IntegrationSeedError &&
      error.code === "PROVIDER_ACCOUNT_ALREADY_CONNECTED",
  );
  assert.equal(updates, 0);
});

test("integration seed hides cross-tenant unique conflicts", async () => {
  const conflict = new Prisma.PrismaClientKnownRequestError(
    "Unique constraint conflict",
    {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["platform", "externalAccountId"] },
    },
  );
  const tx = {
    integrationConnection: {
      findUnique: async () => null,
      create: async () => {
        throw conflict;
      },
      update: async () => assert.fail("Unexpected update"),
    },
  };
  await assert.rejects(
    seedIntegrationConnection(seedInput, seedRunner(tx), () => ({})),
    (error: unknown) =>
      error instanceof IntegrationSeedError &&
      error.code === "PROVIDER_ACCOUNT_ALREADY_CONNECTED" &&
      !error.message.includes(seedInput.externalAccountId),
  );
});

test("external lead keys are deterministic, account-scoped, and delimiter-safe", () => {
  const key = buildExternalLeadKey({
    platform: "META",
    externalAccountId: "account-a",
    externalLeadId: "lead-1",
  });
  assert.equal(
    key,
    buildExternalLeadKey({
      platform: "META",
      externalAccountId: "account-a",
      externalLeadId: "lead-1",
    }),
  );
  assert.match(key, /^v1:[a-f0-9]{64}$/);
  assert.notEqual(
    key,
    buildExternalLeadKey({
      platform: "META",
      externalAccountId: "account-b",
      externalLeadId: "lead-1",
    }),
  );
  assert.notEqual(
    buildExternalLeadKey({
      platform: "META",
      externalAccountId: "account|segment",
      externalLeadId: "lead",
    }),
    buildExternalLeadKey({
      platform: "META",
      externalAccountId: "account",
      externalLeadId: "segment|lead",
    }),
  );
});

test("external lead ingestion creates a lead and its assigned CALL follow-up", async () => {
  const store = makeTx();
  const result = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  assert.deepEqual(result, { status: "CREATED", leadId: "lead-1" });
  assert.equal(store.leads.length, 1);
  assert.equal(store.leads[0]?.source, "META_ADS");
  assert.equal(store.leads[0]?.purpose, "COURSE_ENQUIRY");
  assert.equal(store.leads[0]?.normalizedPhone, "919876543210");
  assert.equal(store.leads[0]?.normalizedEmail, "ada@example.test");
  assert.equal(store.followUps.length, 1);
  assert.equal(store.followUps[0]?.type, "CALL");
  assert.equal(store.followUps[0]?.status, "PENDING");
  assert.equal(
    store.references[0]?.externalLeadId,
    buildExternalLeadKey({
      platform: "META",
      externalAccountId: connection.externalAccountId,
      externalLeadId: "external-lead-1",
    }),
  );
});

test("WEBSITE integration leads use the ADS source", async () => {
  const websiteConnection = { ...connection, platform: "WEBSITE", externalAccountId: "site-a" };
  const store = makeTx([], [websiteConnection]);
  const result = await ingestExternalLeadInTransaction(
    store.tx,
    websiteConnection,
    event({ platform: "WEBSITE", externalLeadId: "website-lead-a" }),
  );
  const duplicate = await ingestExternalLeadInTransaction(
    store.tx,
    websiteConnection,
    event({ platform: "WEBSITE", externalLeadId: "website-lead-a" }),
  );
  assert.equal(result.status, "CREATED");
  assert.deepEqual(duplicate, { status: "IGNORED_DUPLICATE_EVENT" });
  assert.equal(store.leads[0]?.source, "ADS");
  assert.equal(store.leads.length, 1);
  assert.equal(store.references.length, 1);
});

test("repeated external events create no duplicate lead, reference, activity, audit, or follow-up", async () => {
  const store = makeTx();
  const first = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  const activityCount = store.activities.length;
  const auditCount = store.audits.length;
  const followUpCount = store.followUps.length;
  const second = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  assert.deepEqual(first, { status: "CREATED", leadId: "lead-1" });
  assert.deepEqual(second, { status: "IGNORED_DUPLICATE_EVENT" });
  assert.equal(store.leads.length, 1);
  assert.equal(store.references.length, 1);
  assert.equal(store.activities.length, activityCount);
  assert.equal(store.audits.length, auditCount);
  assert.equal(store.followUps.length, followUpCount);
});

test("different accounts can ingest the same provider lead ID independently", async () => {
  const secondConnection = {
    ...connection,
    id: "connection-b",
    externalAccountId: "provider-account-b",
  };
  const store = makeTx([], [connection, secondConnection]);
  const first = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  const second = await ingestExternalLeadInTransaction(
    store.tx,
    secondConnection,
    event({ phone: "+919876543211", email: "second@example.test" }),
  );
  assert.equal(first.status, "CREATED");
  assert.equal(second.status, "CREATED");
  assert.equal(store.leads.length, 2);
  assert.equal(store.references.length, 2);
  assert.notEqual(
    store.references[0]?.externalLeadId,
    store.references[1]?.externalLeadId,
  );
});

test("the same account can ingest different provider lead IDs independently", async () => {
  const store = makeTx();
  const first = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  const second = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event({
      externalLeadId: "external-lead-2",
      phone: "+919876543211",
      email: "second@example.test",
    }),
  );
  assert.equal(first.status, "CREATED");
  assert.equal(second.status, "CREATED");
  assert.equal(store.leads.length, 2);
});

test("the same account and provider lead ID on different platforms are separate events", async () => {
  const googleConnection = {
    ...connection,
    id: "connection-google",
    platform: "GOOGLE",
  };
  const store = makeTx([], [connection, googleConnection]);
  const first = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  const second = await ingestExternalLeadInTransaction(
    store.tx,
    googleConnection,
    event({
      platform: "GOOGLE",
      phone: "+919876543211",
      email: "google@example.test",
    }),
  );
  assert.equal(first.status, "CREATED");
  assert.equal(second.status, "CREATED");
  assert.equal(store.leads.length, 2);
  assert.notEqual(
    store.references[0]?.externalLeadId,
    store.references[1]?.externalLeadId,
  );
});

test("Google ingestion stores ADS and account-scoped v1 keys, deduplicates, and matches contacts", async () => {
  const formA = {
    ...connection,
    id: "google-form-a",
    platform: "GOOGLE",
    externalAccountId: "google-form-a",
  };
  const formB = {
    ...formA,
    id: "google-form-b",
    externalAccountId: "google-form-b",
  };
  const store = makeTx([], [formA, formB]);
  const firstEvent = {
    platform: "GOOGLE",
    externalLeadId: "google-lead-same-id",
    name: "Google Lead",
    phone: "+919876543210",
    email: "google-a@example.test",
    campaign: "google:campaign-a",
  };

  const first = await ingestExternalLeadInTransaction(store.tx, formA, firstEvent);
  const duplicate = await ingestExternalLeadInTransaction(store.tx, formA, firstEvent);
  const otherForm = await ingestExternalLeadInTransaction(store.tx, formB, {
    ...firstEvent,
    phone: "+919876543211",
    email: "google-b@example.test",
  });
  const matchingContact = await ingestExternalLeadInTransaction(store.tx, formA, {
    ...firstEvent,
    externalLeadId: "google-lead-different-id",
    email: "another-email@example.test",
  });

  assert.equal(first.status, "CREATED");
  assert.equal(store.leads[0]?.source, "ADS");
  assert.equal(
    store.references[0]?.externalLeadId,
    buildExternalLeadKey({
      platform: "GOOGLE",
      externalAccountId: formA.externalAccountId,
      externalLeadId: firstEvent.externalLeadId,
    }),
  );
  assert.ok(String(store.references[0]?.externalLeadId).startsWith("v1:"));
  assert.equal(duplicate.status, "IGNORED_DUPLICATE_EVENT");
  assert.equal(otherForm.status, "CREATED");
  assert.notEqual(store.references[0]?.externalLeadId, store.references[1]?.externalLeadId);
  assert.equal(matchingContact.status, "MATCHED_EXISTING");
  assert.equal(store.leads.length, 2);
});

test("WhatsApp ingestion stores WHATSAPP source and an account-scoped v1 key idempotently", async () => {
  const whatsappConnection = {
    ...connection,
    id: "whatsapp-phone-a",
    platform: "WHATSAPP",
    externalAccountId: "whatsapp-phone-number-a",
  };
  const store = makeTx([], [whatsappConnection]);
  const whatsappEvent = {
    platform: "WHATSAPP",
    externalLeadId: "whatsapp-message-a",
    name: "WhatsApp Lead",
    phone: "+919876543210",
    campaign: "whatsapp:ad-a",
  };

  const first = await ingestExternalLeadInTransaction(
    store.tx,
    whatsappConnection,
    whatsappEvent,
  );
  const duplicate = await ingestExternalLeadInTransaction(
    store.tx,
    whatsappConnection,
    whatsappEvent,
  );

  assert.equal(first.status, "CREATED");
  assert.equal(store.leads[0]?.source, "WHATSAPP");
  assert.equal(
    store.references[0]?.externalLeadId,
    buildExternalLeadKey({
      platform: "WHATSAPP",
      externalAccountId: whatsappConnection.externalAccountId,
      externalLeadId: whatsappEvent.externalLeadId,
    }),
  );
  assert.ok(String(store.references[0]?.externalLeadId).startsWith("v1:"));
  assert.equal(duplicate.status, "IGNORED_DUPLICATE_EVENT");
  assert.equal(store.leads.length, 1);
  assert.equal(store.references.length, 1);
});

test("Google ingestion rejects missing contacts and non-Indian phone numbers without writes", async () => {
  const googleConnection = {
    ...connection,
    id: "google-form-validation",
    platform: "GOOGLE",
    externalAccountId: "google-form-validation",
  };
  const missingStore = makeTx([], [googleConnection]);
  const missing = await ingestExternalLeadInTransaction(
    missingStore.tx,
    googleConnection,
    {
      platform: "GOOGLE",
      externalLeadId: "google-no-contact",
      name: "No Contact",
    },
  );
  const invalidStore = makeTx([], [googleConnection]);
  const invalidPhone = await ingestExternalLeadInTransaction(
    invalidStore.tx,
    googleConnection,
    {
      platform: "GOOGLE",
      externalLeadId: "google-invalid-phone",
      name: "Invalid Phone",
      phone: "+1 555 555 0123",
      email: "invalid-phone@example.test",
    },
  );
  assert.deepEqual(missing, { status: "REJECTED_INVALID" });
  assert.deepEqual(invalidPhone, { status: "REJECTED_INVALID" });
  for (const store of [missingStore, invalidStore]) {
    assert.equal(store.leads.length, 0);
    assert.equal(store.references.length, 0);
    assert.equal(store.activities.length, 0);
    assert.equal(store.audits.length, 0);
  }
});

test("P2002 external-reference recovery checks the account-scoped key", async () => {
  const key = buildExternalLeadKey({
    platform: "META",
    externalAccountId: connection.externalAccountId,
    externalLeadId: "external-lead-1",
  });
  const failedAttempt = makeTx([], [connection], [], {
    externalReferenceCreate: p2002([
      "organizationId",
      "platform",
      "externalLeadId",
    ]),
  });
  const concurrentCommit = makeTx(
    [],
    [connection],
    [
      {
        id: "concurrent-ref",
        organizationId: connection.organizationId,
        platform: "META",
        externalLeadId: key,
      },
    ],
  );
  const result = await ingestExternalLead(
    connection,
    event(),
    queuedTenantTransaction([failedAttempt, concurrentCommit]),
  );
  assert.deepEqual(result, { status: "IGNORED_DUPLICATE_EVENT" });
  assert.equal(concurrentCommit.references.length, 1);
});

test("a phone/email P2002 keeps the existing contact-match recovery", async () => {
  const failedAttempt = makeTx([], [connection], [], {
    leadCreate: p2002(["organizationId", "normalizedPhone"]),
  });
  const concurrentCommit = makeTx(
    [
      {
        id: "lead-concurrent",
        organizationId: connection.organizationId,
        normalizedPhone: "919876543210",
        normalizedEmail: null,
      },
    ],
    [connection],
  );
  const result = await ingestExternalLead(
    connection,
    event({ email: undefined }),
    queuedTenantTransaction([failedAttempt, concurrentCommit]),
  );
  assert.deepEqual(result, {
    status: "MATCHED_EXISTING",
    leadId: "lead-concurrent",
  });
  assert.equal(concurrentCommit.activities.length, 1);
  assert.equal(
    concurrentCommit.references[0]?.externalLeadId,
    buildExternalLeadKey({
      platform: "META",
      externalAccountId: connection.externalAccountId,
      externalLeadId: "external-lead-1",
    }),
  );
});

test("webhook account IDs are rejected and the active connection supplies the key account", async () => {
  const spoofedPayload = {
    connectionId: connection.id,
    ...event({ externalAccountId: "spoofed-account" }),
  };
  assert.equal(mockExternalLeadSchema.safeParse(spoofedPayload).success, false);
  assert.equal(
    normalizedExternalLeadSchema.safeParse(
      event({ externalAccountId: "spoofed-account" }),
    ).success,
    false,
  );

  const store = makeTx();
  const connectionRefWithSpoof = {
    id: connection.id,
    organizationId: connection.organizationId,
    externalAccountId: "spoofed-account",
  };
  const result = await ingestExternalLeadInTransaction(
    store.tx,
    connectionRefWithSpoof,
    event(),
  );
  assert.equal(result.status, "CREATED");
  assert.equal(
    store.references[0]?.externalLeadId,
    buildExternalLeadKey({
      platform: "META",
      externalAccountId: connection.externalAccountId,
      externalLeadId: "external-lead-1",
    }),
  );
});

test("inactive integration connections are rejected", async () => {
  const inactive = { ...connection, active: false };
  const store = makeTx([], [inactive]);
  await assert.rejects(
    ingestExternalLeadInTransaction(store.tx, connection, event()),
    (error: unknown) =>
      error instanceof Error &&
      "code" in error &&
      error.code === "INTEGRATION_CONNECTION_NOT_FOUND",
  );
  assert.equal(store.leads.length, 0);
  assert.equal(store.references.length, 0);
});

test("external reference duplicate lookup remains organization-scoped", async () => {
  const key = buildExternalLeadKey({
    platform: "META",
    externalAccountId: connection.externalAccountId,
    externalLeadId: "external-lead-1",
  });
  const store = makeTx(
    [],
    [connection],
    [
      {
        id: "other-org-ref",
        organizationId: "org-b",
        platform: "META",
        externalLeadId: key,
      },
    ],
  );
  const result = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  assert.equal(result.status, "CREATED");
  assert.equal(store.leads.length, 1);
  assert.equal(store.references.length, 2);
});

test("an existing normalized contact is matched and recorded without creating a lead", async () => {
  const existing = {
    id: "lead-existing",
    organizationId: "org-a",
    normalizedPhone: "919876543210",
    normalizedEmail: null,
  };
  const store = makeTx([existing]);
  const result = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event({ email: undefined }),
  );
  assert.deepEqual(result, {
    status: "MATCHED_EXISTING",
    leadId: "lead-existing",
  });
  assert.equal(store.leads.length, 1);
  assert.equal(store.activities.length, 1);
  assert.equal(store.activities[0]?.type, "UPDATED");
  assert.deepEqual(store.activities[0]?.metadata, {
    source: "META_ADS",
    platform: "META",
    campaign: null,
  });
  assert.equal(store.audits.length, 1);
  assert.equal(store.references.length, 1);
  assert.equal(store.followUps.length, 0);
});

test("missing valid contact details return REJECTED_INVALID without side effects", async () => {
  const store = makeTx();
  const result = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event({ phone: undefined, email: undefined }),
  );
  assert.deepEqual(result, { status: "REJECTED_INVALID" });
  assert.equal(store.leads.length, 0);
  assert.equal(store.references.length, 0);
  assert.equal(store.activities.length, 0);
  assert.equal(store.audits.length, 0);
  assert.equal(store.followUps.length, 0);
});

test("external lead purpose is validated and OTHER requires a purpose note", async () => {
  const invalid = await ingestExternalLeadInTransaction(
    makeTx().tx,
    connection,
    event({ purpose: "OTHER" }),
  );
  assert.deepEqual(invalid, { status: "REJECTED_INVALID" });
  const store = makeTx();
  const created = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event({ purpose: "OTHER", purposeNote: "Webinar registration" }),
  );
  assert.equal(created.status, "CREATED");
  assert.equal(store.leads[0]?.purpose, "OTHER");
  assert.equal(store.leads[0]?.purposeNote, "Webinar registration");
});

test("external contact matching remains inside the connection organization", async () => {
  const otherTenantLead = {
    id: "lead-org-b",
    organizationId: "org-b",
    normalizedPhone: "919876543210",
    normalizedEmail: "ada@example.test",
  };
  const store = makeTx([otherTenantLead]);
  const result = await ingestExternalLeadInTransaction(
    store.tx,
    connection,
    event(),
  );
  assert.equal(result.status, "CREATED");
  assert.equal(store.leads.length, 2);
  assert.equal(store.leads[1]?.organizationId, "org-a");
  assert.ok(store.activities.length > 0);
  assert.ok(store.activities.every((activity) => activity.leadId === "lead-1"));
  assert.ok(store.activities.every((activity) => activity.type !== "UPDATED"));
});

test("mock webhook router is absent in production and token-bound outside production", async () => {
  const secret = "test-integration-mock-secret-at-least-32";
  const productionRouter = createIntegrationWebhookRouter({
    environment: "production",
    mockSecret: secret,
  });
  assert.deepEqual(
    productionRouter.stack.flatMap((layer) =>
      "route" in layer && layer.route ? [layer.route.path] : [],
    ),
    ["/meta", "/meta", "/whatsapp", "/whatsapp", "/razorpay", "/google-leads", "/website-leads"],
  );

  let ingested = false;
  const router = createIntegrationWebhookRouter({
    environment: "test",
    mockSecret: secret,
    ingest: async () => {
      ingested = true;
      return { status: "CREATED", leadId: "lead-test" };
    },
  });
  const app = express();
  app.use(express.json());
  app.use("/api/webhooks", router);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/api/webhooks/mock/lead`;
    const body = { connectionId: "connection-a", ...event() };
    const noToken = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(noToken.status, 401);
    assert.equal(noToken.headers.get("set-cookie"), null);
    assert.equal(ingested, false);

    const token = createIntegrationMockToken(
      {
        organizationId: "org-a",
        connectionId: "connection-a",
        expiresAt: Date.now() + 60_000,
      },
      secret,
    );
    const authorized = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-integration-mock-token": token,
      },
      body: JSON.stringify(body),
    });
    assert.equal(authorized.status, 200);
    assert.equal(ingested, true);

    const rateLimitedStatuses: number[] = [];
    for (let attempt = 0; attempt < 19; attempt += 1) {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      rateLimitedStatuses.push(response.status);
    }
    assert.deepEqual(rateLimitedStatuses.slice(0, 18), Array(18).fill(401));
    assert.equal(rateLimitedStatuses[18], 429);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("only the exact mock POST path is exempt from CSRF validation", () => {
  assert.equal(
    isMockWebhookCsrfExempt("POST", "/api/webhooks/mock/lead"),
    true,
  );
  assert.equal(
    isMockWebhookCsrfExempt("GET", "/api/webhooks/mock/lead"),
    false,
  );
  assert.equal(
    isMockWebhookCsrfExempt("POST", "/api/webhooks/mock/lead/"),
    false,
  );
  assert.equal(isMockWebhookCsrfExempt("POST", "/api/webhooks/other"), false);
  assert.equal(
    isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/meta"),
    true,
  );
  assert.equal(
    isIntegrationWebhookCsrfExempt("GET", "/api/webhooks/meta"),
    false,
  );
  assert.equal(
    isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/meta/"),
    false,
  );
  assert.equal(
    isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/google-leads"),
    true,
  );
  assert.equal(
    isIntegrationWebhookCsrfExempt("GET", "/api/webhooks/google-leads"),
    false,
  );
  assert.equal(
    isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/google-leads/"),
    false,
  );
  assert.equal(
    isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/google-leads/other"),
    false,
  );
});

test("integration credentials are encrypted before persistence fields are built", () => {
  const encrypted = encryptIntegrationCredentials({
    secret: "provider-secret",
    accessToken: "provider-access-token",
  });
  assert.notEqual(encrypted.secretEncrypted, "provider-secret");
  assert.notEqual(encrypted.accessTokenEncrypted, "provider-access-token");
  assert.equal(decryptSecret(encrypted.secretEncrypted!), "provider-secret");
  assert.equal(
    decryptSecret(encrypted.accessTokenEncrypted!),
    "provider-access-token",
  );
});

const metaSignature = (rawBody: Buffer, secret: string) =>
  `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;

const invokeRouteHandler = async (
  handler: RequestHandler,
  request: Record<string, unknown>,
) =>
  new Promise<{ status: number; body: unknown; contentType: unknown }>(
    (resolve, reject) => {
      const responseState: {
        status: number;
        body: unknown;
        contentType: unknown;
      } = { status: 200, body: undefined, contentType: undefined };
      const response = {
        status(code: number) {
          responseState.status = code;
          return this;
        },
        type(contentType: string) {
          responseState.contentType = contentType;
          return this;
        },
        send(body: unknown) {
          responseState.body = body;
          resolve(responseState);
          return this;
        },
        sendStatus(code: number) {
          responseState.status = code;
          responseState.body = undefined;
          resolve(responseState);
          return this;
        },
      };
      try {
        handler(
          request as never,
          response as never,
          (error?: unknown) => (error ? reject(error) : undefined),
        );
      } catch (error) {
        reject(error);
      }
    },
  );

test("Meta handshake and webhook verify secrets and the exact raw bytes", async () => {
  const appSecret = "meta-app-secret-for-signature-tests";
  const verifyToken = "meta-verification-token";
  const persisted: Array<{ pageId: string; leadgenId: string }> = [];
  const handshakeHandler = createMetaHandshakeHandler(verifyToken);
  const handshake = await invokeRouteHandler(handshakeHandler, {
    query: {
      "hub.mode": "subscribe",
      "hub.verify_token": verifyToken,
      "hub.challenge": "challenge-123",
    },
  });
  assert.equal(handshake.status, 200);
  assert.equal(handshake.contentType, "text/plain");
  assert.equal(handshake.body, "challenge-123");
  const rejectedHandshake = await invokeRouteHandler(handshakeHandler, {
    query: {
      "hub.mode": "subscribe",
      "hub.verify_token": "wrong",
      "hub.challenge": "challenge-123",
    },
  });
  assert.equal(rejectedHandshake.status, 403);
  const wrongLengthHandshake = await invokeRouteHandler(handshakeHandler, {
    query: {
      "hub.mode": "subscribe",
      "hub.verify_token": "x",
      "hub.challenge": "challenge-123",
    },
  });
  assert.equal(wrongLengthHandshake.status, 403);

  const handler = createMetaWebhookHandler({
    appSecret,
    persistEvent: async (pageId, leadgenId) => {
      persisted.push({ pageId, leadgenId });
      return { status: "RECORDED", connection: { id: "conn-a", organizationId: "org-a" } };
    },
  });
  const rawBody = Buffer.from(
    '{  "object" : "page", "entry" : [{"changes":[{"field":"leadgen","value":{"leadgen_id":"lead-a","page_id":"page-a"}}]}]  }',
  );
  const requestFor = (signature?: string) => ({
    body: rawBody,
    get: (name: string) =>
      name.toLowerCase() === "x-hub-signature-256" ? signature : undefined,
  });
  const canonicalBody = Buffer.from(
    JSON.stringify(JSON.parse(rawBody.toString("utf8"))),
  );
  const normalizedSignature = await invokeRouteHandler(
    handler,
    requestFor(metaSignature(canonicalBody, appSecret)),
  );
  assert.equal(normalizedSignature.status, 401);
  const missingSignature = await invokeRouteHandler(handler, requestFor());
  assert.equal(missingSignature.status, 401);
  assert.deepEqual(persisted, []);

  const accepted = await invokeRouteHandler(
    handler,
    requestFor(metaSignature(rawBody, appSecret)),
  );
  assert.equal(accepted.status, 200);
  assert.equal(accepted.contentType, "text/plain");
  assert.equal(accepted.body, "EVENT_RECEIVED");
  assert.deepEqual(persisted, [{ pageId: "page-a", leadgenId: "lead-a" }]);
});

test("Meta event inbox resolves pages under tenant context and deduplicates per connection", async () => {
  const pageConnections = [
    { id: "connection-a", organizationId: "org-a", page: "page-a", active: true },
    { id: "connection-b", organizationId: "org-b", page: "page-b", active: true },
  ];
  const inserted = new Set<string>();
  const tenantCalls: string[] = [];
  const runner = (async <T>(organizationId: string, callback: (tx: never) => Promise<T>) => {
    tenantCalls.push(organizationId);
    const tx = {
      integrationConnection: {
        findFirst: async ({ where }: { where: { externalAccountId: string } }) =>
          pageConnections.find(
            (connection) =>
              connection.organizationId === organizationId &&
              connection.page === where.externalAccountId,
          ) ?? null,
      },
      metaWebhookEvent: {
        createMany: async ({ data }: { data: Array<{ connectionId: string; externalEventId: string }> }) => {
          const [event] = data;
          assert.ok(event);
          const key = `${organizationId}:${event.connectionId}:${event.externalEventId}`;
          if (inserted.has(key)) return { count: 0 };
          inserted.add(key);
          return { count: 1 };
        },
      },
    };
    return callback(tx as never);
  }) as unknown as typeof tenantTransaction;
  const organizations = async () => ["org-a", "org-b"];

  const first = await persistMetaWebhookEvent("page-a", "same-lead", runner, organizations);
  const duplicate = await persistMetaWebhookEvent("page-a", "same-lead", runner, organizations);
  const otherPage = await persistMetaWebhookEvent("page-b", "same-lead", runner, organizations);
  const unknown = await persistMetaWebhookEvent("page-unknown", "other-lead", runner, organizations);

  assert.equal(first.status, "RECORDED");
  assert.equal(duplicate.status, "DUPLICATE");
  assert.equal(otherPage.status, "RECORDED");
  assert.equal(unknown.status, "UNKNOWN_OR_INACTIVE");
  assert.equal(inserted.size, 2);
  assert.ok(tenantCalls.includes("org-a"));
  assert.ok(tenantCalls.includes("org-b"));
  assert.equal(
    otherPage.status === "RECORDED" ? otherPage.connection.organizationId : "",
    "org-b",
  );
});

test("Meta Graph field mapping handles name, phone, email, custom course, and campaign variants", () => {
  assert.deepEqual(
    mapMetaGraphLead(
      {
        field_data: [
          { name: "full_name", values: ["  Ada Example  "] },
          { name: "phone_number", values: ["+91 98765 43210"] },
          { name: "email", values: ["ada@example.test"] },
          { name: "program_question", values: ["Mathematics"] },
        ],
        ad_name: "Summer Ad",
      },
      ["program_question"],
    ),
    {
      name: "Ada Example",
      phone: "+91 98765 43210",
      email: "ada@example.test",
      course: "Mathematics",
      campaign: "Summer Ad",
    },
  );
  assert.deepEqual(
    mapMetaGraphLead(
      {
        field_data: [
          { name: "first_name", values: ["Grace"] },
          { name: "last_name", values: ["Hopper"] },
          { name: "course_name", values: ["Computer Science"] },
        ],
        form_name: "Lead Form",
      },
      ["course_name"],
    ),
    {
      name: "Grace Hopper",
      course: "Computer Science",
      campaign: "Lead Form",
    },
  );
});

test("Meta Graph client uses a bearer header and maps provider errors without exposing credentials", async () => {
  const accessToken = "access-token-never-in-url";
  let capturedUrl = "";
  let capturedAuthorization = "";
  const client = createMetaGraphClient({
    version: "v27.0",
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      capturedAuthorization = new Headers(init?.headers).get("authorization") ?? "";
      return new Response(JSON.stringify({ field_data: [] }), { status: 200 });
    },
  });
  const lead = await client.fetchLead(accessToken, "lead-id");
  assert.deepEqual(lead.field_data, []);
  assert.equal(capturedUrl, "https://graph.facebook.com/v27.0/lead-id");
  assert.equal(capturedUrl.includes(accessToken), false);
  assert.equal(capturedAuthorization, `Bearer ${accessToken}`);
});

test("Meta numeric provider IDs retain their exact digits when JSON is parsed", () => {
  const parsed = JSON.parse(
    preserveMetaNumericIds(
      '{"leadgen_id":90071992547409931234,"page_id":12345678901234567890,"form_id":42}',
    ),
  ) as Record<string, string>;
  assert.equal(parsed.leadgen_id, "90071992547409931234");
  assert.equal(parsed.page_id, "12345678901234567890");
  assert.equal(parsed.form_id, "42");
});

test("Meta worker retries Graph failures and fences status updates with the lease token", async () => {
  const accessToken = "worker-access-token-never-log";
  const encryptedToken = encryptIntegrationCredentials({ accessToken }).accessTokenEncrypted!;
  const updates: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  const runTenant = (async <T>(_organizationId: string, callback: (tx: never) => Promise<T>) =>
    callback({
      metaWebhookEvent: {
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          updates.push(args);
          return { count: 1 };
        },
      },
    } as never)) as unknown as typeof tenantTransaction;
  const originalError = console.error;
  const logs: string[] = [];
  console.error = (...values: unknown[]) => logs.push(values.join(" "));
  try {
    await processClaimedMetaEvent(
      {
        id: "event-a",
        organizationId: "org-a",
        connectionId: "connection-a",
        externalEventId: "lead-a",
        retryCount: 0,
        leaseToken: "b9d61476-0917-4da9-991b-71a1d22307be",
        accessTokenEncrypted: encryptedToken,
      },
      {
        graphClient: {
          fetchLead: async () => {
            throw new Error(`failure ${accessToken} and provider response`);
          },
        },
        runTenantTransaction: runTenant,
        now: () => new Date("2026-12-05T00:00:00Z"),
      },
    );
  } finally {
    console.error = originalError;
  }
  assert.equal(updates.length, 1);
  assert.equal(updates[0]?.where.status, "PROCESSING");
  assert.equal(updates[0]?.where.leaseToken, "b9d61476-0917-4da9-991b-71a1d22307be");
  assert.equal(updates[0]?.data.status, "RETRY");
  assert.equal(updates[0]?.data.retryCount, 1);
  assert.equal(updates[0]?.data.lastErrorCode, "META_WEBHOOK_PROCESSING_FAILED");
  assert.ok(!logs.join(" ").includes(accessToken));
  assert.ok(!logs.join(" ").includes("provider response"));
});

test("Meta worker retry can ingest successfully and completes only its current lease", async () => {
  const updates: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }> = [];
  const runTenant = (async <T>(_organizationId: string, callback: (tx: never) => Promise<T>) =>
    callback({
      metaWebhookEvent: {
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          updates.push(args);
          return { count: 1 };
        },
      },
    } as never)) as unknown as typeof tenantTransaction;
  let ingested: unknown;
  await processClaimedMetaEvent(
    {
      id: "event-a",
      organizationId: "org-a",
      connectionId: "connection-a",
      externalEventId: "lead-a",
      retryCount: 1,
      leaseToken: "f2c88d8b-ec47-46ed-9f06-4ff13904f935",
      accessTokenEncrypted: encryptIntegrationCredentials({ accessToken: "access-token" }).accessTokenEncrypted!,
    },
    {
      graphClient: {
        fetchLead: async () => ({
          field_data: [
            { name: "first_name", values: ["Ada"] },
            { name: "last_name", values: ["Example"] },
            { name: "phone_number", values: ["+91 98765 43210"] },
          ],
        }),
      },
      ingest: async (connectionRef, normalized) => {
        ingested = { connectionRef, normalized };
        return { status: "CREATED", leadId: "lead-created" };
      },
      runTenantTransaction: runTenant,
      now: () => new Date("2026-12-05T00:00:00Z"),
    },
  );
  assert.deepEqual(ingested, {
    connectionRef: { id: "connection-a", organizationId: "org-a" },
    normalized: {
      platform: "META",
      externalLeadId: "lead-a",
      name: "Ada Example",
      phone: "+91 98765 43210",
    },
  });
  assert.equal(updates[0]?.where.leaseToken, "f2c88d8b-ec47-46ed-9f06-4ff13904f935");
  assert.equal(updates[0]?.data.status, "SUCCEEDED");
});

test("a stale Meta worker cannot overwrite a newer lease result", async () => {
  let updateWhere: Record<string, unknown> | undefined;
  const runner = (async <T>(_organizationId: string, callback: (tx: never) => Promise<T>) =>
    callback({
      metaWebhookEvent: {
        updateMany: async (args: { where: Record<string, unknown> }) => {
          updateWhere = args.where;
          return { count: 0 };
        },
      },
    } as never)) as unknown as typeof tenantTransaction;
  const originalError = console.error;
  const logs: string[] = [];
  console.error = (...values: unknown[]) => logs.push(values.join(" "));
  try {
    await processClaimedMetaEvent(
      {
        id: "event-a",
        organizationId: "org-a",
        connectionId: "connection-a",
        externalEventId: "lead-a",
        retryCount: 0,
        leaseToken: "a8f85c7f-96cf-41db-b69c-a84fb1326ba1",
        accessTokenEncrypted: encryptIntegrationCredentials({ accessToken: "access-token" }).accessTokenEncrypted!,
      },
      {
        graphClient: { fetchLead: async () => ({ field_data: [] }) },
        ingest: async () => ({ status: "CREATED", leadId: "lead-created" }),
        runTenantTransaction: runner,
      },
    );
  } finally {
    console.error = originalError;
  }
  assert.equal(updateWhere?.leaseToken, "a8f85c7f-96cf-41db-b69c-a84fb1326ba1");
  assert.ok(logs.includes("META_WEBHOOK_STALE_LEASE_RESULT_IGNORED"));
});

test("the worker keeps identical leadgen IDs scoped to their own page connections", async () => {
  const created: string[] = [];
  const runner = (async <T>(_organizationId: string, callback: (tx: never) => Promise<T>) =>
    callback({
      metaWebhookEvent: {
        updateMany: async () => ({ count: 1 }),
      },
    } as never)) as unknown as typeof tenantTransaction;
  const encryptedToken = encryptIntegrationCredentials({ accessToken: "access-token" }).accessTokenEncrypted!;
  for (const [connectionId, organizationId] of [
    ["connection-a", "org-a"],
    ["connection-b", "org-b"],
  ]) {
    await processClaimedMetaEvent(
      {
        id: `event-${connectionId}`,
        organizationId,
        connectionId,
        externalEventId: "same-provider-lead-id",
        retryCount: 0,
        leaseToken: connectionId === "connection-a"
          ? "9f99d3d4-5b68-4962-9e35-85cf0dfd59bd"
          : "0b4e33ec-ff39-4c6e-b889-4f3ff2753df4",
        accessTokenEncrypted: encryptedToken,
      },
      {
        graphClient: { fetchLead: async () => ({ field_data: [] }) },
        ingest: async (connection, normalized) => {
          const leadInput = normalized as { externalLeadId: string };
          created.push(`${connection.organizationId}:${connection.id}:${leadInput.externalLeadId}`);
          return { status: "CREATED", leadId: `lead-${connection.id}` };
        },
        runTenantTransaction: runner,
      },
    );
  }
  assert.deepEqual(created, [
    "org-a:connection-a:same-provider-lead-id",
    "org-b:connection-b:same-provider-lead-id",
  ]);
});

test("Meta worker env validates defaults, overrides, and lease safety margin", () => {
  const base = {
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL!,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET!,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET!,
    JWT_PLATFORM_ACCESS_SECRET: process.env.JWT_PLATFORM_ACCESS_SECRET!,
    MFA_CHALLENGE_SECRET: process.env.MFA_CHALLENGE_SECRET!,
    WEB_ORIGIN: process.env.WEB_ORIGIN!,
    MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY!,
    SMTP_HOST: process.env.SMTP_HOST!,
    SMTP_PORT: process.env.SMTP_PORT!,
    SMTP_SECURE: process.env.SMTP_SECURE!,
    SMTP_USER: process.env.SMTP_USER!,
    SMTP_PASS: process.env.SMTP_PASS!,
    SMTP_SENDER_EMAIL: process.env.SMTP_SENDER_EMAIL!,
    SMTP_SENDER_NAME: process.env.SMTP_SENDER_NAME!,
  };
  const defaults = envSchema.parse(base);
  assert.equal(defaults.META_WORKER_ENABLED, true);
  assert.equal(defaults.META_WORKER_POLL_INTERVAL_MS, 1_000);
  assert.equal(defaults.META_WORKER_BATCH_SIZE, 1);
  assert.equal(defaults.META_WORKER_LEASE_TIMEOUT_MS, 30_000);

  const overrides = envSchema.parse({
    ...base,
    META_WORKER_ENABLED: "false",
    META_WORKER_POLL_INTERVAL_MS: "2500",
    META_WORKER_BATCH_SIZE: "4",
    META_WORKER_LEASE_TIMEOUT_MS: String(META_GRAPH_FETCH_TIMEOUT_MS + 5_000),
  });
  assert.equal(overrides.META_WORKER_ENABLED, false);
  assert.equal(overrides.META_WORKER_POLL_INTERVAL_MS, 2_500);
  assert.equal(overrides.META_WORKER_BATCH_SIZE, 4);
  assert.equal(
    overrides.META_WORKER_LEASE_TIMEOUT_MS,
    META_GRAPH_FETCH_TIMEOUT_MS + 5_000,
  );
  assert.equal(
    envSchema.safeParse({ ...base, META_WORKER_POLL_INTERVAL_MS: "5001" }).success,
    false,
  );
  assert.equal(
    envSchema.safeParse({
      ...base,
      META_WORKER_LEASE_TIMEOUT_MS: String(META_GRAPH_FETCH_TIMEOUT_MS + 4_999),
    }).success,
    false,
  );
});

test("Meta worker does not start in test mode or when disabled", async () => {
  let scans = 0;
  let timersCreated = 0;
  const timers: WorkerTimerApi = {
    setTimeout: () => { timersCreated += 1; return timersCreated; },
    clearTimeout: () => {},
  };
  for (const options of [
    { environment: "test", enabled: true },
    { environment: "development", enabled: false },
  ]) {
    const stop = startMetaWebhookWorker({
      ...options,
      timers,
      listOrganizations: async () => { scans += 1; return []; },
    });
    await stop();
  }
  assert.equal(scans, 0);
  assert.equal(timersCreated, 0);
});

test("Meta worker backs off when idle and resets polling after a claim", async () => {
  const scheduled: Array<{ callback: () => void | Promise<void>; delay: number }> = [];
  const timers: WorkerTimerApi = {
    setTimeout: (callback, delay) => { scheduled.push({ callback, delay }); return scheduled.length; },
    clearTimeout: () => {},
  };
  const emptyEvent: import("./meta-webhook-worker.js").ClaimedMetaEvent = {
    id: "event-a",
    organizationId: "org-a",
    connectionId: "connection-a",
    externalEventId: "lead-a",
    retryCount: 0,
    leaseToken: "a8f85c7f-96cf-41db-b69c-a84fb1326ba1",
    accessTokenEncrypted: encryptIntegrationCredentials({ accessToken: "access-token" }).accessTokenEncrypted!,
  };
  let claims = 0;
  const runner = (async <T>(_organizationId: string, callback: (tx: never) => Promise<T>) =>
    callback({ metaWebhookEvent: { updateMany: async () => ({ count: 1 }) } } as never)) as unknown as typeof tenantTransaction;
  const stop = startMetaWebhookWorker({
    environment: "development",
    enabled: true,
    pollIntervalMs: 1_000,
    listOrganizations: async () => ["org-a"],
    claimEvents: async () => (++claims < 4 ? [] : [emptyEvent]),
    graphClient: { fetchLead: async () => ({ field_data: [] }) },
    ingest: async () => ({ status: "CREATED", leadId: "lead-created" }),
    runTenantTransaction: runner,
    timers,
  });
  const waitForScheduled = async () => {
    for (let i = 0; i < 20 && scheduled.length === 0; i += 1)
      await new Promise((resolve) => setImmediate(resolve));
    assert.ok(scheduled.length > 0);
    return scheduled.shift()!;
  };
  try {
    let scheduledTimer = await waitForScheduled();
    assert.equal(scheduledTimer.delay, 2_000);
    await scheduledTimer.callback();
    scheduledTimer = await waitForScheduled();
    assert.equal(scheduledTimer.delay, 4_000);
    await scheduledTimer.callback();
    scheduledTimer = await waitForScheduled();
    assert.equal(scheduledTimer.delay, 5_000);
    await scheduledTimer.callback();
    scheduledTimer = await waitForScheduled();
    assert.equal(scheduledTimer.delay, 1_000);
  } finally {
    await stop();
  }
});

test("stopping Meta worker waits for an in-flight sweep", async () => {
  let releaseClaim!: () => void;
  let claimStarted!: () => void;
  const claimStartedPromise = new Promise<void>((resolve) => { claimStarted = resolve; });
  const claimGate = new Promise<void>((resolve) => { releaseClaim = resolve; });
  const timers: WorkerTimerApi = {
    setTimeout: () => 1,
    clearTimeout: () => {},
  };
  const stop = startMetaWebhookWorker({
    environment: "development",
    enabled: true,
    listOrganizations: async () => ["org-a"],
    claimEvents: async () => { claimStarted(); await claimGate; return []; },
    timers,
  });
  await claimStartedPromise;
  let stopped = false;
  const stopping = stop().then(() => { stopped = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, false);
  releaseClaim();
  await stopping;
  assert.equal(stopped, true);
});

import "dotenv/config";
import { createHmac, randomUUID } from "node:crypto";
import type { MetaGraphClient } from "../src/modules/integrations/meta-webhook.js";
import type { ClaimedMetaEvent } from "../src/modules/integrations/meta-webhook-worker.js";

const PAGE_ID = "1475186149012057";
const API_URL = "http://localhost:4000/api/webhooks/meta";

export const buildSignedMetaLead = (appSecret: string, leadgenId: string) => {
  const payload = JSON.stringify({
    object: "page",
    entry: [
      {
        id: PAGE_ID,
        time: Math.floor(Date.now() / 1000),
        changes: [
          {
            field: "leadgen",
            value: {
              leadgen_id: leadgenId,
              page_id: PAGE_ID,
              form_id: "simulated-form",
              created_time: Math.floor(Date.now() / 1000),
            },
          },
        ],
      },
    ],
  });
  const signature = createHmac("sha256", appSecret)
    .update(payload)
    .digest("hex");
  return { payload, signature: `sha256=${signature}` };
};

export const fakeMetaGraphClient: MetaGraphClient = {
  fetchLead: async (_accessToken, leadgenId) => ({
    field_data: [
      { name: "full_name", values: ["Meta Simulator Lead"] },
      {
        name: "phone_number",
        values: [
          `+919${leadgenId.replace(/\D/g, "").slice(-9).padStart(9, "0")}`,
        ],
      },
      { name: "email", values: ["meta-simulator@example.test"] },
      { name: "course", values: ["Simulator Course"] },
    ],
  }),
};

export const assertMetaSimulationAllowed = (
  environment: string | undefined,
) => {
  if (environment === "production")
    throw new Error("META_LEAD_SIMULATION_DISABLED_IN_PRODUCTION");
};

export const safeSimulationErrorCode = (error: unknown): string => {
  if (!(error instanceof Error)) return "UNKNOWN_ERROR";
  const candidates = [
    error as Error & {
      code?: unknown;
      meta?: { code?: unknown };
      cause?: unknown;
    },
    error.cause as { code?: unknown; meta?: { code?: unknown } } | undefined,
  ];
  for (const candidate of candidates) {
    for (const code of [candidate?.code, candidate?.meta?.code]) {
      if (typeof code === "string" && /^P2\d{3}$/.test(code))
        return `PRISMA_${code}`;
      if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code))
        return `DATABASE_${code}`;
    }
  }
  if (error.message === "META_ACCESS_TOKEN_DECRYPT_FAILED")
    return "DECRYPT_FAILED";
  if (error.message === "META_LEAD_REJECTED_INVALID") return "VALIDATION";
  if (/organization context/i.test(error.message)) return "TENANT_CONTEXT";
  if (
    /relation .* does not exist|column .* does not exist/i.test(error.message)
  )
    return "DATABASE_SCHEMA_MISMATCH";
  if (/permission denied|row-level security/i.test(error.message))
    return "DATABASE_PERMISSION";
  if (/invalid .* invocation|unknown argument/i.test(error.message))
    return "PRISMA_VALIDATION_ERROR";
  if (error.name === "PrismaClientValidationError")
    return "PRISMA_VALIDATION_ERROR";
  if (error.name === "PrismaClientKnownRequestError") return "PRISMA_ERROR";
  if (error.name === "PrismaClientInitializationError")
    return "PRISMA_INITIALIZATION_ERROR";
  if (error.name === "TypeError") return "TYPE_ERROR";
  if (error.name === "ReferenceError") return "REFERENCE_ERROR";
  if (error.name === "RangeError") return "RANGE_ERROR";
  return "ERROR";
};

export const formatSimulationDebugFailure = (step: string, errorCode: string) =>
  `Meta lead simulation failed at ${step} (${errorCode}).`;

const main = async () => {
  let client: typeof import("../src/lib/prisma.js").prisma | undefined;
  let step = "STARTUP";
  let diagnosticCode = "ERROR";
  const debug =
    process.argv.includes("--debug") || process.env.SIMULATE_DEBUG === "1";
  try {
    step = "ENVIRONMENT_GUARD";
    assertMetaSimulationAllowed(process.env.NODE_ENV);
    if (process.env.META_WORKER_ENABLED !== "false")
      throw new Error("META_BACKGROUND_WORKER_MUST_BE_DISABLED");
    const appSecret = process.env.META_APP_SECRET;
    if (!appSecret) throw new Error("META_APP_SECRET_MISSING");

    step = "DATABASE_CONNECT";
    const database = await import("../src/lib/prisma.js");
    const worker =
      await import("../src/modules/integrations/meta-webhook-worker.js");
    const ingestion = await import("../src/modules/integrations/ingestion.js");
    client = database.prisma;
    const leadgenId = `sim-${randomUUID()}`;
    const signed = buildSignedMetaLead(appSecret, leadgenId);
    step = "WEBHOOK_POST";
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": signed.signature,
      },
      body: signed.payload,
    });
    if (!response.ok) throw new Error("META_WEBHOOK_POST_FAILED");

    step = "CONNECTION_LOOKUP";
    const organizations = await database.listActiveOrganizationIds();
    let claimedEvent: ClaimedMetaEvent | undefined;
    for (const organizationId of organizations) {
      const found = await database.tenantTransaction(
        organizationId,
        async (tx) => {
          const connection = await tx.integrationConnection.findFirst({
            where: {
              platform: "META",
              externalAccountId: PAGE_ID,
              active: true,
            },
            select: { id: true, accessTokenEncrypted: true },
          });
          if (!connection) return undefined;
          const event = await tx.metaWebhookEvent.findFirst({
            where: {
              organizationId,
              connectionId: connection.id,
              externalEventId: leadgenId,
              status: "PENDING",
            },
            select: {
              id: true,
              connectionId: true,
              externalEventId: true,
              retryCount: true,
            },
          });
          if (!event) return undefined;
          const leaseToken = randomUUID();
          const claimed = await tx.metaWebhookEvent.updateMany({
            where: { id: event.id, organizationId, status: "PENDING" },
            data: {
              status: "PROCESSING",
              leaseToken,
              leaseExpiresAt: new Date(Date.now() + 30_000),
            },
          });
          if (claimed.count !== 1) return undefined;
          return {
            ...event,
            organizationId,
            leaseToken,
            accessTokenEncrypted: connection.accessTokenEncrypted,
          };
        },
      );
      if (found) {
        claimedEvent = found;
        break;
      }
    }
    if (!claimedEvent) {
      const hasConnection = await Promise.all(
        organizations.map((organizationId) =>
          database.tenantTransaction(organizationId, async (tx) =>
            Boolean(
              await tx.integrationConnection.findFirst({
                where: {
                  platform: "META",
                  externalAccountId: PAGE_ID,
                  active: true,
                },
                select: { id: true },
              }),
            ),
          ),
        ),
      );
      if (!hasConnection.some(Boolean)) throw new Error("CONNECTION_NOT_FOUND");
      throw new Error("META_SIMULATED_EVENT_NOT_CLAIMED");
    }

    let stage:
      | "ACCESS_TOKEN_DECRYPTION"
      | "FAKE_GRAPH_FETCH"
      | "LEAD_INGESTION" = "ACCESS_TOKEN_DECRYPTION";
    let ingestionError: unknown;
    const graphClient: MetaGraphClient = {
      fetchLead: async (...args) => {
        stage = "FAKE_GRAPH_FETCH";
        return fakeMetaGraphClient.fetchLead(...args);
      },
    };
    const ingestWithDiagnostics: typeof ingestion.ingestExternalLead = async (
      ...args
    ) => {
      stage = "LEAD_INGESTION";
      try {
        return await ingestion.ingestExternalLead(...args);
      } catch (error) {
        ingestionError = error;
        throw error;
      }
    };
    step = "WORKER_INGESTION";
    await worker.processClaimedMetaEvent(claimedEvent, {
      graphClient,
      ingest: ingestWithDiagnostics,
    });
    step = "VERIFY_RESULT";
    const result = await database.tenantTransaction(
      claimedEvent.organizationId,
      async (tx) => {
        const event = await tx.metaWebhookEvent.findFirst({
          where: {
            organizationId: claimedEvent.organizationId,
            externalEventId: leadgenId,
          },
          select: { status: true, lastErrorCode: true },
        });
        return event;
      },
    );
    if (result?.status !== "SUCCEEDED") {
      if (ingestionError !== undefined) {
        step = "LEAD_INGESTION";
        diagnosticCode = safeSimulationErrorCode(ingestionError);
      } else if (result?.lastErrorCode === "META_ACCESS_TOKEN_DECRYPT_FAILED") {
        step = "ACCESS_TOKEN_DECRYPTION";
        diagnosticCode = "DECRYPT_FAILED";
      } else if (result?.lastErrorCode === "META_LEAD_REJECTED_INVALID") {
        step = "LEAD_VALIDATION";
        diagnosticCode = "VALIDATION";
      } else if (result?.lastErrorCode?.startsWith("META_GRAPH_")) {
        step = "FAKE_GRAPH_FETCH";
        diagnosticCode = "FAKE_GRAPH_ERROR";
      } else if (result?.lastErrorCode === "META_WEBHOOK_PROCESSING_FAILED") {
        step = stage;
        diagnosticCode = "ERROR";
      } else if (result?.lastErrorCode) {
        step = stage;
        diagnosticCode = result.lastErrorCode;
      } else {
        throw new Error("META_LEAD_SIMULATION_FAILED");
      }
      const failure = new Error("META_LEAD_SIMULATION_FAILED");
      (
        failure as Error & { simulationStep?: string; simulationCode?: string }
      ).simulationStep = step;
      (
        failure as Error & { simulationStep?: string; simulationCode?: string }
      ).simulationCode = diagnosticCode;
      throw failure;
    }
    console.log("Meta lead simulation completed.");
  } catch (error) {
    const details = error as Error & {
      simulationStep?: string;
      simulationCode?: string;
    };
    const code = details.simulationCode ?? safeSimulationErrorCode(error);
    const failedStep = details.simulationStep ?? step;
    const safeCodes = new Set([
      "META_LEAD_SIMULATION_DISABLED_IN_PRODUCTION",
      "META_BACKGROUND_WORKER_MUST_BE_DISABLED",
      "META_APP_SECRET_MISSING",
      "META_WEBHOOK_POST_FAILED",
      "CONNECTION_NOT_FOUND",
      "META_SIMULATED_EVENT_NOT_CLAIMED",
    ]);
    if (debug) {
      const safeCode =
        safeCodes.has(code) ||
        /^(DECRYPT_FAILED|VALIDATION|TENANT_CONTEXT|DATABASE_[A-Z0-9_]+|PRISMA_[A-Z0-9_]+|FAKE_GRAPH_ERROR|TYPE_ERROR|REFERENCE_ERROR|RANGE_ERROR|ERROR|UNKNOWN_ERROR)$/.test(
          code,
        )
          ? code
          : safeSimulationErrorCode(error);
      console.error(formatSimulationDebugFailure(failedStep, safeCode));
    } else {
      console.error(safeCodes.has(code) ? code : "META_LEAD_SIMULATION_FAILED");
    }
    process.exitCode = 1;
  } finally {
    await client?.$disconnect();
  }
};

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/simulate-meta-lead.ts"))
  await main();

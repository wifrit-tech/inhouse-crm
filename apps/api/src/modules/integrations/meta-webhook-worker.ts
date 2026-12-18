import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { listActiveOrganizationIds, tenantTransaction } from "../../lib/prisma.js";
import { env } from "../../lib/tokens.js";
import { ingestExternalLead } from "./ingestion.js";
import {
  accessTokenForConnection,
  createMetaGraphClient,
  mapMetaGraphLead,
  MetaWebhookError,
  type MetaGraphClient,
} from "./meta-webhook.js";

const MAX_POLL_INTERVAL_MS = 5_000;
const MAX_RETRIES = 10;
const MAX_BACKOFF_MS = 60 * 60 * 1_000;

export type ClaimedMetaEvent = {
  id: string;
  organizationId: string;
  connectionId: string;
  externalEventId: string;
  retryCount: number;
  leaseToken: string;
  accessTokenEncrypted: string | null;
};

type MetaWebhookIngest = typeof ingestExternalLead;
type WorkerTransactionRunner = typeof tenantTransaction;
type OrganizationLister = typeof listActiveOrganizationIds;
type ClaimRunner = (
  organizationId: string,
  batchSize: number,
  leaseTimeoutMs: number,
) => Promise<ClaimedMetaEvent[]>;
export type WorkerTimerApi = {
  setTimeout(callback: () => void | Promise<void>, delayMs: number): unknown;
  clearTimeout(timer: unknown): void;
};

const systemTimers: WorkerTimerApi = {
  setTimeout: (callback, delayMs) => {
    const timer = setTimeout(() => void callback(), delayMs);
    timer.unref();
    return timer;
  },
  clearTimeout: (timer) =>
    clearTimeout(timer as ReturnType<typeof setTimeout>),
};

const safeLog = (code: string) => console.error(code);

const claimEventsForOrganization = async (
  organizationId: string,
  runTenantTransaction: WorkerTransactionRunner = tenantTransaction,
  now = new Date(),
  batchSize = env.META_WORKER_BATCH_SIZE,
  leaseTimeoutMs = env.META_WORKER_LEASE_TIMEOUT_MS,
): Promise<ClaimedMetaEvent[]> =>
  runTenantTransaction(organizationId, async (tx) => {
    await tx.metaWebhookEvent.updateMany({
      where: {
        organizationId,
        status: "PROCESSING",
        leaseExpiresAt: { lte: now },
        retryCount: { gte: MAX_RETRIES - 1 },
      },
      data: {
        status: "FAILED",
        processedAt: now,
        nextRetryAt: null,
        leaseExpiresAt: null,
        leaseToken: null,
        lastErrorCode: "META_WORKER_LEASE_EXPIRED",
      },
    });

    const eligible = await tx.$queryRaw<
      Array<{
        id: string;
        connectionId: string;
        externalEventId: string;
        status: "PENDING" | "RETRY" | "PROCESSING";
        retryCount: number;
      }>
    >`
      SELECT "id", "connectionId", "externalEventId", "status", "retryCount"
      FROM public."MetaWebhookEvent"
      WHERE "organizationId" = ${organizationId}
        AND "retryCount" < ${MAX_RETRIES}
        AND (
          ("status" IN ('PENDING'::"MetaWebhookEventStatus", 'RETRY'::"MetaWebhookEventStatus")
            AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${now}))
          OR
          ("status" = 'PROCESSING'::"MetaWebhookEventStatus"
            AND "leaseExpiresAt" <= ${now})
        )
      ORDER BY "receivedAt", "id"
      FOR UPDATE SKIP LOCKED
      LIMIT ${batchSize}
    `;

    const claims: ClaimedMetaEvent[] = [];
    for (const event of eligible) {
      const leaseToken = randomUUID();
      const retryCount =
        event.status === "PROCESSING" ? event.retryCount + 1 : event.retryCount;
      await tx.metaWebhookEvent.updateMany({
        where: {
          id: event.id,
          organizationId,
          status: event.status,
        },
        data: {
          status: "PROCESSING",
          retryCount,
          leaseToken,
          leaseExpiresAt: new Date(now.getTime() + leaseTimeoutMs),
          nextRetryAt: null,
        },
      });

      const connection = await tx.integrationConnection.findFirst({
        where: {
          id: event.connectionId,
          organizationId,
          platform: "META",
          active: true,
        },
        select: { id: true, accessTokenEncrypted: true },
      });
      if (!connection) {
        await tx.metaWebhookEvent.updateMany({
          where: {
            id: event.id,
            organizationId,
            status: "PROCESSING",
            leaseToken,
          },
          data: {
            status: "IGNORED",
            processedAt: now,
            leaseExpiresAt: null,
            leaseToken: null,
            lastErrorCode: "META_CONNECTION_INACTIVE",
          },
        });
        continue;
      }
      claims.push({
        ...event,
        organizationId,
        retryCount,
        leaseToken,
        accessTokenEncrypted: connection.accessTokenEncrypted,
      });
    }
    return claims;
  });

const finishClaim = async (
  event: ClaimedMetaEvent,
  data: Prisma.MetaWebhookEventUpdateManyMutationInput,
  runTenantTransaction: WorkerTransactionRunner,
) => {
  const result = await runTenantTransaction(event.organizationId, (tx) =>
    tx.metaWebhookEvent.updateMany({
      where: {
        id: event.id,
        organizationId: event.organizationId,
        status: "PROCESSING",
        leaseToken: event.leaseToken,
      },
      data,
    }),
  );
  if (result.count === 0) safeLog("META_WEBHOOK_STALE_LEASE_RESULT_IGNORED");
};

const retryableFailure = async (
  event: ClaimedMetaEvent,
  code: string,
  runTenantTransaction: WorkerTransactionRunner,
  now: Date,
) => {
  const retryCount = event.retryCount + 1;
  const terminal = retryCount >= MAX_RETRIES;
  const delay = Math.min(
    5_000 * 2 ** Math.max(0, retryCount - 1),
    MAX_BACKOFF_MS,
  );
  await finishClaim(
    event,
    {
      status: terminal ? "FAILED" : "RETRY",
      retryCount,
      lastErrorCode: code.slice(0, 80),
      nextRetryAt: terminal ? null : new Date(now.getTime() + delay),
      processedAt: terminal ? now : null,
      leaseExpiresAt: null,
      leaseToken: null,
    },
    runTenantTransaction,
  );
  safeLog(code);
};

export const processClaimedMetaEvent = async (
  event: ClaimedMetaEvent,
  options: {
    graphClient?: MetaGraphClient;
    ingest?: MetaWebhookIngest;
    runTenantTransaction?: WorkerTransactionRunner;
    now?: () => Date;
  } = {},
) => {
  const runTenantTransaction = options.runTenantTransaction ?? tenantTransaction;
  const now = options.now ?? (() => new Date());
  try {
    const token = accessTokenForConnection(event.accessTokenEncrypted);
    const lead = await (options.graphClient ?? createMetaGraphClient()).fetchLead(
      token,
      event.externalEventId,
    );
    const normalized = {
      platform: "META" as const,
      externalLeadId: event.externalEventId,
      ...mapMetaGraphLead(lead),
    };
    const result = await (options.ingest ?? ingestExternalLead)(
      { id: event.connectionId, organizationId: event.organizationId },
      normalized,
    );
    if (result.status === "REJECTED_INVALID") {
      await finishClaim(
        event,
        {
          status: "IGNORED",
          processedAt: now(),
          lastErrorCode: "META_LEAD_REJECTED_INVALID",
          nextRetryAt: null,
          leaseExpiresAt: null,
          leaseToken: null,
        },
        runTenantTransaction,
      );
      return;
    }
    await finishClaim(
      event,
      {
        status: "SUCCEEDED",
        processedAt: now(),
        lastErrorCode: null,
        nextRetryAt: null,
        leaseExpiresAt: null,
        leaseToken: null,
      },
      runTenantTransaction,
    );
  } catch (error) {
    const code =
      error instanceof MetaWebhookError
        ? error.code
        : "META_WEBHOOK_PROCESSING_FAILED";
    await retryableFailure(event, code, runTenantTransaction, now());
  }
};

export const startMetaWebhookWorker = (
  options: {
    listOrganizations?: OrganizationLister;
    runTenantTransaction?: WorkerTransactionRunner;
    graphClient?: MetaGraphClient;
    ingest?: MetaWebhookIngest;
    claimEvents?: ClaimRunner;
    environment?: string;
    enabled?: boolean;
    pollIntervalMs?: number;
    batchSize?: number;
    leaseTimeoutMs?: number;
    timers?: WorkerTimerApi;
  } = {},
) => {
  if (
    (options.environment ?? env.NODE_ENV) === "test" ||
    !(options.enabled ?? env.META_WORKER_ENABLED)
  )
    return async () => {};

  const listOrganizations = options.listOrganizations ?? listActiveOrganizationIds;
  const runTenantTransaction = options.runTenantTransaction ?? tenantTransaction;
  const graphClient = options.graphClient ?? createMetaGraphClient();
  const basePollIntervalMs = options.pollIntervalMs ?? env.META_WORKER_POLL_INTERVAL_MS;
  if (!Number.isInteger(basePollIntervalMs) || basePollIntervalMs < 1 || basePollIntervalMs > MAX_POLL_INTERVAL_MS)
    throw new Error("META_WORKER_POLL_INTERVAL_MS must be an integer between 1 and 5000");
  const batchSize = options.batchSize ?? env.META_WORKER_BATCH_SIZE;
  const leaseTimeoutMs = options.leaseTimeoutMs ?? env.META_WORKER_LEASE_TIMEOUT_MS;
  const claimEvents =
    options.claimEvents ??
    ((organizationId: string) =>
      claimEventsForOrganization(
        organizationId,
        runTenantTransaction,
        new Date(),
        batchSize,
        leaseTimeoutMs,
      ));
  const timers = options.timers ?? systemTimers;
  let stopped = false;
  let timer: unknown;
  let inFlightSweep: Promise<void> | undefined;
  let currentPollIntervalMs = basePollIntervalMs;

  const sweep = async (): Promise<boolean> => {
    if (stopped) return false;
    return (async () => {
      let claimedAny = false;
      let organizations: string[];
      try {
        organizations = await listOrganizations();
      } catch {
        safeLog("META_WEBHOOK_ORGANIZATION_SCAN_FAILED");
        return false;
      }
      for (const organizationId of organizations) {
        if (stopped) break;
        try {
          const claims = await claimEvents(
            organizationId,
            batchSize,
            leaseTimeoutMs,
          );
          if (claims.length > 0) {
            claimedAny = true;
            currentPollIntervalMs = basePollIntervalMs;
          }
          await Promise.all(claims.map(async (event) => {
            try {
              await processClaimedMetaEvent(event, {
                graphClient,
                ingest: options.ingest,
                runTenantTransaction,
              });
            } catch {
              safeLog("META_WEBHOOK_EVENT_WORKER_FAILED");
            }
          }));
        } catch {
          safeLog("META_WEBHOOK_CLAIM_FAILED");
        }
      }
      return claimedAny;
    })();
  };

  const scheduleNext = (delayMs: number) => {
    if (stopped) return;
    timer = timers.setTimeout(async () => {
      if (stopped) return;
      await runSweep();
    }, delayMs);
  };
  const runSweep = async () => {
    if (stopped || inFlightSweep) return inFlightSweep;
    const task = (async () => {
      const claimed = await sweep();
      if (stopped) return;
      currentPollIntervalMs = claimed
        ? basePollIntervalMs
        : Math.min(currentPollIntervalMs * 2, MAX_POLL_INTERVAL_MS);
      scheduleNext(currentPollIntervalMs);
    })();
    inFlightSweep = task;
    try {
      await task;
    } finally {
      if (inFlightSweep === task) inFlightSweep = undefined;
    }
  };

  void runSweep();
  return async () => {
    stopped = true;
    if (timer !== undefined) timers.clearTimeout(timer);
    await inFlightSweep;
  };
};

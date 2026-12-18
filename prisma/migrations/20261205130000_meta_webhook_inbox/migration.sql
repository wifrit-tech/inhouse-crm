CREATE TYPE "MetaWebhookEventStatus" AS ENUM (
  'PENDING',
  'PROCESSING',
  'RETRY',
  'SUCCEEDED',
  'IGNORED',
  'FAILED'
);

CREATE TABLE "MetaWebhookEvent" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "externalEventId" TEXT NOT NULL,
  "status" "MetaWebhookEventStatus" NOT NULL DEFAULT 'PENDING',
  "retryCount" INTEGER NOT NULL DEFAULT 0,
  "nextRetryAt" TIMESTAMP(3),
  "lastErrorCode" VARCHAR(80),
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "processedAt" TIMESTAMP(3),
  "leaseExpiresAt" TIMESTAMP(3),
  "leaseToken" UUID,

  CONSTRAINT "MetaWebhookEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MetaWebhookEvent_connectionId_organizationId_fkey"
    FOREIGN KEY ("connectionId", "organizationId")
    REFERENCES "IntegrationConnection"("id", "organizationId")
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MetaWebhookEvent_organizationId_connectionId_externalEventId_key"
  ON "MetaWebhookEvent"("organizationId", "connectionId", "externalEventId");

CREATE INDEX "MetaWebhookEvent_org_status_retry_idx"
  ON "MetaWebhookEvent"(
    "organizationId",
    "status",
    "nextRetryAt",
    "receivedAt"
  );

CREATE INDEX "MetaWebhookEvent_org_status_lease_idx"
  ON "MetaWebhookEvent"(
    "organizationId",
    "status",
    "leaseExpiresAt"
  );

ALTER TABLE "MetaWebhookEvent" ENABLE ROW LEVEL SECURITY;

CREATE POLICY meta_webhook_event_isolation ON "MetaWebhookEvent"
  USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());

ALTER TYPE "SyncStatus" ADD VALUE IF NOT EXISTS 'QUEUED';
ALTER TYPE "SyncStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';
ALTER TYPE "SyncStatus" ADD VALUE IF NOT EXISTS 'COMPLETED_WITH_ERRORS';
ALTER TYPE "SyncStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

ALTER TABLE "LeadImportJob"
  ADD COLUMN "options" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN "totalRows" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "createdCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "updatedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "skippedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "failedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "startedAt" TIMESTAMP(3),
  ADD COLUMN "finishedAt" TIMESTAMP(3);

CREATE INDEX "Lead_organizationId_source_idx"
  ON "Lead"("organizationId", "source");

CREATE INDEX "Lead_organizationId_assignedEmployeeId_lifecycleStatus_idx"
  ON "Lead"("organizationId", "assignedEmployeeId", "lifecycleStatus");

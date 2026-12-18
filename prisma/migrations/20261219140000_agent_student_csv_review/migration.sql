CREATE TYPE "AgentStudentImportBatchStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS');
CREATE TYPE "AgentStudentImportRowStatus" AS ENUM ('IMPORTED', 'REVIEW', 'INVALID', 'FAILED');
CREATE TYPE "AgentStudentDuplicateMatchType" AS ENUM ('PHONE', 'EMAIL', 'AMBIGUOUS');
CREATE TYPE "AgentStudentDuplicateReviewStatus" AS ENUM ('PENDING', 'ATTACHED', 'REJECTED');

CREATE TABLE "AgentStudentImportBatch" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "sourceFileName" TEXT NOT NULL,
  "status" "AgentStudentImportBatchStatus" NOT NULL DEFAULT 'COMPLETED',
  "totalRows" INTEGER NOT NULL DEFAULT 0,
  "importedCount" INTEGER NOT NULL DEFAULT 0,
  "reviewCount" INTEGER NOT NULL DEFAULT 0,
  "invalidCount" INTEGER NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "uploadedById" TEXT NOT NULL,
  "defaultAgentId" TEXT NOT NULL,
  "defaultAssigneeId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentStudentImportBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentStudentImportBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentImportBatch_uploadedById_organizationId_fkey" FOREIGN KEY ("uploadedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentImportBatch_defaultAgentId_organizationId_fkey" FOREIGN KEY ("defaultAgentId", "organizationId") REFERENCES "Agent"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentImportBatch_defaultAssigneeId_organizationId_fkey" FOREIGN KEY ("defaultAssigneeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AgentStudentImportBatch_id_organizationId_key" ON "AgentStudentImportBatch"("id", "organizationId");
CREATE INDEX "AgentStudentImportBatch_organizationId_createdAt_idx" ON "AgentStudentImportBatch"("organizationId", "createdAt");
CREATE INDEX "AgentStudentImportBatch_organizationId_uploadedById_createdAt_idx" ON "AgentStudentImportBatch"("organizationId", "uploadedById", "createdAt");

CREATE TABLE "AgentStudentImportRow" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "rowNumber" INTEGER NOT NULL,
  "rawValues" JSONB NOT NULL,
  "normalizedPhone" TEXT,
  "normalizedEmail" TEXT,
  "status" "AgentStudentImportRowStatus" NOT NULL,
  "errorText" TEXT,
  "createdStudentId" TEXT,
  "matchedLeadId" TEXT,
  "agentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentStudentImportRow_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentStudentImportRow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentImportRow_batchId_organizationId_fkey" FOREIGN KEY ("batchId", "organizationId") REFERENCES "AgentStudentImportBatch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentImportRow_agentId_organizationId_fkey" FOREIGN KEY ("agentId", "organizationId") REFERENCES "Agent"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentImportRow_createdStudentId_organizationId_fkey" FOREIGN KEY ("createdStudentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentImportRow_matchedLeadId_organizationId_fkey" FOREIGN KEY ("matchedLeadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AgentStudentImportRow_batchId_rowNumber_key" ON "AgentStudentImportRow"("batchId", "rowNumber");
CREATE UNIQUE INDEX "AgentStudentImportRow_id_organizationId_key" ON "AgentStudentImportRow"("id", "organizationId");
CREATE INDEX "AgentStudentImportRow_organizationId_status_createdAt_idx" ON "AgentStudentImportRow"("organizationId", "status", "createdAt");

CREATE TABLE "AgentStudentDuplicateReview" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "rowId" TEXT NOT NULL,
  "matchedStudentId" TEXT,
  "matchedLeadId" TEXT,
  "matchType" "AgentStudentDuplicateMatchType" NOT NULL,
  "status" "AgentStudentDuplicateReviewStatus" NOT NULL DEFAULT 'PENDING',
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentStudentDuplicateReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentStudentDuplicateReview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentDuplicateReview_rowId_organizationId_fkey" FOREIGN KEY ("rowId", "organizationId") REFERENCES "AgentStudentImportRow"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentDuplicateReview_matchedStudentId_organizationId_fkey" FOREIGN KEY ("matchedStudentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentDuplicateReview_matchedLeadId_organizationId_fkey" FOREIGN KEY ("matchedLeadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentStudentDuplicateReview_resolvedById_organizationId_fkey" FOREIGN KEY ("resolvedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AgentStudentDuplicateReview_id_organizationId_key" ON "AgentStudentDuplicateReview"("id", "organizationId");
CREATE UNIQUE INDEX "AgentStudentDuplicateReview_rowId_matchedStudentId_matchedLeadId_matchType_key" ON "AgentStudentDuplicateReview"("rowId", "matchedStudentId", "matchedLeadId", "matchType");
CREATE INDEX "AgentStudentDuplicateReview_organizationId_status_createdAt_idx" ON "AgentStudentDuplicateReview"("organizationId", "status", "createdAt");
CREATE INDEX "AgentStudentDuplicateReview_organizationId_resolvedById_resolvedAt_idx" ON "AgentStudentDuplicateReview"("organizationId", "resolvedById", "resolvedAt");

ALTER TABLE "AgentStudentImportBatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentStudentImportBatch" FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_student_import_batch_isolation ON "AgentStudentImportBatch" FOR ALL USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "AgentStudentImportRow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentStudentImportRow" FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_student_import_row_isolation ON "AgentStudentImportRow" FOR ALL USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "AgentStudentDuplicateReview" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentStudentDuplicateReview" FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_student_duplicate_review_isolation ON "AgentStudentDuplicateReview" FOR ALL USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

GRANT SELECT, INSERT, UPDATE ON TABLE "AgentStudentImportBatch" TO crm_app;
GRANT SELECT, INSERT, UPDATE ON TABLE "AgentStudentImportRow" TO crm_app;
GRANT SELECT, INSERT, UPDATE ON TABLE "AgentStudentDuplicateReview" TO crm_app;

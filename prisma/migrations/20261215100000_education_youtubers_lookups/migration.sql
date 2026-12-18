CREATE TYPE "LookupCategory" AS ENUM (
  'STUDENT_STATUS', 'DOC_TYPE', 'DOCUMENT_STATUS', 'TRANSLATION_STATUS',
  'APPLICATION_STATUS', 'EXAM_TYPE', 'EXAM_MODE', 'EXAM_STATUS',
  'PROCESS_STATUS', 'TICKET_STATUS', 'DOCUMENT_CONDITION', 'BATCH_STATUS',
  'BATCH_STUDENT_STATUS'
);

CREATE TABLE "LookupValue" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "category" "LookupCategory" NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "systemKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LookupValue_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LookupValue_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "LookupValue_id_organizationId_key"
  ON "LookupValue"("id", "organizationId");
CREATE UNIQUE INDEX "LookupValue_organizationId_category_code_key"
  ON "LookupValue"("organizationId", "category", "code");
CREATE INDEX "LookupValue_organizationId_category_isActive_sortOrder_idx"
  ON "LookupValue"("organizationId", "category", "isActive", "sortOrder");

CREATE TABLE "YouTuber" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "email" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "YouTuber_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "YouTuber_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "YouTuber_id_organizationId_key"
  ON "YouTuber"("id", "organizationId");
CREATE UNIQUE INDEX "YouTuber_organizationId_name_key"
  ON "YouTuber"("organizationId", "name");
CREATE INDEX "YouTuber_organizationId_isActive_idx"
  ON "YouTuber"("organizationId", "isActive");

ALTER TABLE "Lead" ADD COLUMN "youTuberId" TEXT;
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_youTuberId_organizationId_fkey"
  FOREIGN KEY ("youTuberId", "organizationId")
  REFERENCES "YouTuber"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Lead_organizationId_youTuberId_idx"
  ON "Lead"("organizationId", "youTuberId");
CREATE INDEX "LeadActivity_organizationId_leadId_createdAt_idx"
  ON "LeadActivity"("organizationId", "leadId", "createdAt");
CREATE INDEX "LeadNote_organizationId_leadId_createdAt_idx"
  ON "LeadNote"("organizationId", "leadId", "createdAt");
CREATE INDEX "LeadBranchHistory_organizationId_leadId_changedAt_idx"
  ON "LeadBranchHistory"("organizationId", "leadId", "changedAt");

ALTER TABLE "LookupValue" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LookupValue" FORCE ROW LEVEL SECURITY;
CREATE POLICY lookup_value_organization_isolation ON "LookupValue"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "LookupValue" TO crm_app;

ALTER TABLE "YouTuber" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "YouTuber" FORCE ROW LEVEL SECURITY;
CREATE POLICY youtuber_organization_isolation ON "YouTuber"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "YouTuber" TO crm_app;

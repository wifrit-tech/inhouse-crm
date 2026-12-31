-- College details for the Colleges page. Both columns stay empty until an admin fills them in.
CREATE TYPE "CollegeType" AS ENUM ('SELF', 'OTHER');
ALTER TABLE "College"
  ADD COLUMN "state" TEXT,
  ADD COLUMN "collegeType" "CollegeType";

-- Document Translation: one row per college application that was sent to a translator.
CREATE TYPE "DocumentTranslationStatus" AS ENUM ('APPLIED', 'RECEIVED');
CREATE TABLE "DocumentTranslation" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "translatorId" TEXT NOT NULL,
  "status" "DocumentTranslationStatus" NOT NULL DEFAULT 'APPLIED',
  "remarks" TEXT,
  "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "appliedById" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3),
  "receivedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DocumentTranslation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentTranslation_received_check" CHECK (("status" = 'RECEIVED') = ("receivedAt" IS NOT NULL)),
  CONSTRAINT "DocumentTranslation_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentTranslation_applicationId_organizationId_fkey"
    FOREIGN KEY ("applicationId", "organizationId") REFERENCES "CollegeApplication"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentTranslation_translatorId_organizationId_fkey"
    FOREIGN KEY ("translatorId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentTranslation_appliedById_organizationId_fkey"
    FOREIGN KEY ("appliedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentTranslation_receivedById_organizationId_fkey"
    FOREIGN KEY ("receivedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DocumentTranslation_id_organizationId_key" ON "DocumentTranslation"("id", "organizationId");
CREATE UNIQUE INDEX "DocumentTranslation_applicationId_organizationId_key" ON "DocumentTranslation"("applicationId", "organizationId");
CREATE INDEX "DocumentTranslation_organizationId_status_idx" ON "DocumentTranslation"("organizationId", "status");
CREATE INDEX "DocumentTranslation_organizationId_translatorId_idx" ON "DocumentTranslation"("organizationId", "translatorId");

ALTER TABLE "DocumentTranslation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DocumentTranslation" FORCE ROW LEVEL SECURITY;
CREATE POLICY document_translation_organization_isolation ON "DocumentTranslation"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "DocumentTranslation" TO crm_app;

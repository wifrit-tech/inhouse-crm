-- Clash Leads, used by INTERNAL workspaces only. Everything here is an addition with a safe default, so existing
-- code and rows, including every SAAS organization, keep working unchanged.
CREATE TYPE "LeadClashChannel" AS ENUM ('MANUAL', 'CSV_IMPORT', 'META', 'GOOGLE', 'WHATSAPP', 'WEBSITE');
CREATE TYPE "LeadClashMatch" AS ENUM ('PHONE', 'EMAIL', 'PHONE_AND_EMAIL');

ALTER TABLE "Lead" ADD COLUMN "clashCount" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "lastClashAt" TIMESTAMP(3);
CREATE INDEX "Lead_organizationId_lastClashAt_idx" ON "Lead"("organizationId", "lastClashAt");

ALTER TABLE "LeadImportJob" ADD COLUMN "clashedCount" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "fileHash" TEXT;

CREATE TABLE "LeadClashAttempt" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "channel" "LeadClashChannel" NOT NULL,
  "matchedField" "LeadClashMatch" NOT NULL,
  "attemptedById" TEXT,
  "submitted" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadClashAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadClashAttempt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeadClashAttempt_leadId_organizationId_fkey" FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeadClashAttempt_attemptedById_organizationId_fkey" FOREIGN KEY ("attemptedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "LeadClashAttempt_id_organizationId_key" ON "LeadClashAttempt"("id", "organizationId");
CREATE INDEX "LeadClashAttempt_organizationId_leadId_createdAt_idx" ON "LeadClashAttempt"("organizationId", "leadId", "createdAt");

ALTER TABLE "LeadClashAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LeadClashAttempt" FORCE ROW LEVEL SECURITY;
CREATE POLICY lead_clash_attempt_isolation ON "LeadClashAttempt" FOR ALL USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

-- The history can be added to and read, but not changed or removed.
REVOKE UPDATE, DELETE ON TABLE "LeadClashAttempt" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "LeadClashAttempt" TO crm_app;

-- Organization Admins of INTERNAL workspaces can open Clash Leads. Other roles and SAAS organizations get nothing.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
    SELECT gen_random_uuid()::text, o."id", 'CRM_ORGANIZATION_ADMIN', 'leads:clash-view', 'ALL'
    FROM "Organization" o
    WHERE o."id" = org_id AND o."workspaceType" = 'INTERNAL'
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
  END LOOP;
END $$;

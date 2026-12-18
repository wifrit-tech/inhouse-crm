-- Extend the existing Leads tables without discarding their legacy columns or
-- lookup relations and the legacy status column.
BEGIN;

DO $$
DECLARE invalid_values text;
BEGIN
  SELECT string_agg(type, ', ' ORDER BY type) INTO invalid_values
  FROM (SELECT DISTINCT type FROM "LeadActivity"
        WHERE type IS NULL OR upper(btrim(type)) NOT IN
          ('CREATED', 'UPDATED', 'STATUS_CHANGED', 'ASSIGNED', 'REASSIGNED',
           'NOTE_ADDED', 'FOLLOW_UP_SET', 'MARKED_LOST')) a;
  IF invalid_values IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot migrate LeadActivity.type; unsupported values: %', invalid_values;
  END IF;
END
$$;

CREATE TYPE "LeadLifecycleStatus" AS ENUM (
  'NEW', 'CONTACTED', 'QUALIFIED', 'FOLLOW_UP', 'CONVERTED', 'LOST'
);
CREATE TYPE "LeadSourceKind" AS ENUM (
  'MANUAL', 'WEBSITE', 'ADS', 'WHATSAPP', 'META_ADS', 'REFERRAL', 'OTHER'
);
CREATE TYPE "LeadActivityType" AS ENUM (
  'CREATED', 'UPDATED', 'STATUS_CHANGED', 'ASSIGNED', 'REASSIGNED',
  'NOTE_ADDED', 'FOLLOW_UP_SET', 'MARKED_LOST'
);

ALTER TABLE "Lead" ADD COLUMN "normalizedPhone" TEXT;
ALTER TABLE "Lead" ADD COLUMN "normalizedEmail" TEXT;
ALTER TABLE "Lead" ADD COLUMN "course" TEXT;
ALTER TABLE "Lead" ADD COLUMN "source" "LeadSourceKind";
ALTER TABLE "Lead" ADD COLUMN "campaign" TEXT;
ALTER TABLE "Lead" ADD COLUMN "createdById" TEXT;
ALTER TABLE "Lead" ADD COLUMN "nextFollowUpAt" TIMESTAMP(3);
ALTER TABLE "Lead" ADD COLUMN "lostAt" TIMESTAMP(3);
ALTER TABLE "Lead" ADD COLUMN "lifecycleStatus" "LeadLifecycleStatus" NOT NULL DEFAULT 'NEW';
ALTER TABLE "User" ADD COLUMN "managerId" TEXT;
ALTER TABLE "LeadAssignment" ADD COLUMN "fromEmployeeId" TEXT;
ALTER TABLE "LeadFollowUp" ADD COLUMN "createdById" TEXT;

UPDATE "Lead"
SET "normalizedPhone" = NULLIF(regexp_replace(phone, '[^0-9]', '', 'g'), ''),
    "normalizedEmail" = NULLIF(lower(btrim(email)), '');

ALTER TABLE "LeadActivity" ALTER COLUMN type TYPE "LeadActivityType"
  USING upper(btrim(type))::"LeadActivityType";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Lead"
    WHERE "deletedAt" IS NULL AND "normalizedPhone" IS NOT NULL
    GROUP BY "organizationId", "normalizedPhone" HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot create active normalized-phone uniqueness: duplicate leads exist within an organization';
  END IF;
END
$$;

CREATE UNIQUE INDEX "Lead_active_organization_normalizedPhone_key"
  ON "Lead"("organizationId", "normalizedPhone")
  WHERE "deletedAt" IS NULL AND "normalizedPhone" IS NOT NULL AND "normalizedPhone" <> '';
CREATE INDEX "Lead_organizationId_normalizedEmail_idx"
  ON "Lead"("organizationId", "normalizedEmail");
CREATE INDEX "Lead_organizationId_lifecycleStatus_idx"
  ON "Lead"("organizationId", "lifecycleStatus");
CREATE INDEX "Lead_organizationId_assignedEmployeeId_idx"
  ON "Lead"("organizationId", "assignedEmployeeId");
CREATE INDEX "Lead_organizationId_createdAt_idx"
  ON "Lead"("organizationId", "createdAt");
CREATE INDEX "Lead_organizationId_nextFollowUpAt_idx"
  ON "Lead"("organizationId", "nextFollowUpAt");
CREATE INDEX "User_organizationId_managerId_idx"
  ON "User"("organizationId", "managerId");

ALTER TABLE "User" ADD CONSTRAINT "User_managerId_organizationId_fkey"
  FOREIGN KEY ("managerId", "organizationId") REFERENCES "User"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_createdById_organizationId_fkey"
  FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_fromEmployeeId_organizationId_fkey"
  FOREIGN KEY ("fromEmployeeId", "organizationId") REFERENCES "User"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadFollowUp" ADD CONSTRAINT "LeadFollowUp_createdById_organizationId_fkey"
  FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "User" VALIDATE CONSTRAINT "User_managerId_organizationId_fkey";
ALTER TABLE "Lead" VALIDATE CONSTRAINT "Lead_createdById_organizationId_fkey";
ALTER TABLE "LeadAssignment" VALIDATE CONSTRAINT "LeadAssignment_fromEmployeeId_organizationId_fkey";
ALTER TABLE "LeadFollowUp" VALIDATE CONSTRAINT "LeadFollowUp_createdById_organizationId_fkey";

INSERT INTO "RoleGrant" (id, "organizationId", role, permission, scope)
SELECT gen_random_uuid()::text, o.id, p.role::"Role", p.permission, p.scope::"GrantScope"
FROM "Organization" o
CROSS JOIN (VALUES
  ('CRM_ORGANIZATION_ADMIN', 'leads:create', 'ALL'),
  ('CRM_ORGANIZATION_ADMIN', 'leads:update', 'ALL'),
  ('CRM_ORGANIZATION_ADMIN', 'leads:assign', 'ALL'),
  ('CRM_ORGANIZATION_ADMIN', 'leads:mark-lost', 'ALL'),
  ('SALES_MANAGER', 'leads:create', 'TEAM'),
  ('SALES_MANAGER', 'leads:update', 'TEAM'),
  ('SALES_MANAGER', 'leads:assign', 'TEAM'),
  ('SALES_MANAGER', 'leads:mark-lost', 'TEAM'),
  ('SALES_REPRESENTATIVE', 'leads:create', 'SELF'),
  ('SALES_REPRESENTATIVE', 'leads:update', 'SELF'),
  ('SALES_REPRESENTATIVE', 'leads:assign', 'NONE'),
  ('SALES_REPRESENTATIVE', 'leads:mark-lost', 'SELF'),
  ('CRM_ANALYST', 'leads:create', 'NONE'),
  ('CRM_ANALYST', 'leads:update', 'NONE'),
  ('CRM_ANALYST', 'leads:assign', 'NONE'),
  ('CRM_ANALYST', 'leads:mark-lost', 'NONE'),
  ('SUPPORT_AGENT', 'leads:create', 'NONE'),
  ('SUPPORT_AGENT', 'leads:update', 'NONE'),
  ('SUPPORT_AGENT', 'leads:assign', 'NONE'),
  ('SUPPORT_AGENT', 'leads:mark-lost', 'NONE')
) AS p(role, permission, scope)
ON CONFLICT ("organizationId", role, permission) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE "User", "Lead", "LeadAssignment", "LeadNote", "LeadActivity", "LeadFollowUp"
  TO crm_app;
ALTER DEFAULT PRIVILEGES FOR ROLE crm_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crm_app;
ALTER DEFAULT PRIVILEGES FOR ROLE crm_migrator IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO crm_app;
COMMIT;

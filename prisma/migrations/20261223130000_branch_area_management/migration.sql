BEGIN;

ALTER TABLE "Branch" ADD COLUMN "branchNumber" INTEGER;
ALTER TABLE "Branch" ADD COLUMN "managerId" TEXT;
ALTER TABLE "Lead" ADD COLUMN "areaId" TEXT;

CREATE TABLE "OrganizationBranchNumberCounter" (
  "organizationId" TEXT NOT NULL,
  "nextBranchNumber" INTEGER NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrganizationBranchNumberCounter_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "OrganizationBranchNumberCounter_positive_check" CHECK ("nextBranchNumber" > 0)
);
CREATE TABLE "BranchArea" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BranchArea_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "BranchAreaValue" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "areaId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "normalizedValue" TEXT NOT NULL,
  "displayValue" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BranchAreaValue_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BranchAreaValue_kind_check" CHECK ("kind" IN ('NAME', 'ALIAS', 'PINCODE')),
  CONSTRAINT "BranchAreaValue_normalizedValue_check" CHECK (length("normalizedValue") > 0)
);
CREATE TABLE "BranchLeadAssignmentCursor" (
  "organizationId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "lastAssignedUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BranchLeadAssignmentCursor_pkey" PRIMARY KEY ("organizationId", "branchId")
);

WITH numbered AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "organizationId" ORDER BY "createdAt", "id")::INTEGER AS number
  FROM "Branch"
)
UPDATE "Branch" b SET "branchNumber" = n.number FROM numbered n WHERE n."id" = b."id";

-- Migration role runs outside tenant RLS context. Assert complete backfill before constraints.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Branch" WHERE "branchNumber" IS NULL) THEN
    RAISE EXCEPTION 'Branch branchNumber backfill incomplete';
  END IF;
END $$;

ALTER TABLE "Branch" ALTER COLUMN "branchNumber" SET NOT NULL;
INSERT INTO "OrganizationBranchNumberCounter" ("organizationId", "nextBranchNumber")
SELECT o."id", COALESCE(MAX(b."branchNumber"), 0) + 1
FROM "Organization" o LEFT JOIN "Branch" b ON b."organizationId" = o."id"
GROUP BY o."id";

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM "Organization") <> (SELECT COUNT(*) FROM "OrganizationBranchNumberCounter") THEN
    RAISE EXCEPTION 'Organization branch counter backfill incomplete';
  END IF;
END $$;

CREATE UNIQUE INDEX "Branch_organizationId_branchNumber_key" ON "Branch" ("organizationId", "branchNumber");
CREATE UNIQUE INDEX "Branch_organizationId_normalizedBranchName_key" ON "Branch" ("organizationId", lower(btrim("branchName")));
CREATE UNIQUE INDEX "BranchArea_id_organizationId_key" ON "BranchArea" ("id", "organizationId");
CREATE UNIQUE INDEX "BranchAreaValue_id_organizationId_key" ON "BranchAreaValue" ("id", "organizationId");
CREATE UNIQUE INDEX "BranchArea_active_normalizedName_key" ON "BranchArea" ("organizationId", "normalizedName") WHERE "isActive";
CREATE UNIQUE INDEX "BranchAreaValue_active_name_alias_key" ON "BranchAreaValue" ("organizationId", "normalizedValue") WHERE "isActive" AND "kind" IN ('NAME', 'ALIAS');
CREATE UNIQUE INDEX "BranchAreaValue_active_pincode_key" ON "BranchAreaValue" ("organizationId", "normalizedValue") WHERE "isActive" AND "kind" = 'PINCODE';
CREATE INDEX "BranchArea_branch_active_idx" ON "BranchArea" ("organizationId", "branchId", "isActive");
CREATE INDEX "BranchAreaValue_area_active_idx" ON "BranchAreaValue" ("organizationId", "areaId", "isActive");
CREATE INDEX "Lead_organizationId_areaId_idx" ON "Lead" ("organizationId", "areaId");
CREATE INDEX "Branch_organizationId_managerId_idx" ON "Branch" ("organizationId", "managerId");

ALTER TABLE "OrganizationBranchNumberCounter" ADD CONSTRAINT "OrganizationBranchNumberCounter_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchArea" ADD CONSTRAINT "BranchArea_branchId_organizationId_fkey"
  FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchArea" ADD CONSTRAINT "BranchArea_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchAreaValue" ADD CONSTRAINT "BranchAreaValue_areaId_organizationId_fkey"
  FOREIGN KEY ("areaId", "organizationId") REFERENCES "BranchArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchAreaValue" ADD CONSTRAINT "BranchAreaValue_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchLeadAssignmentCursor" ADD CONSTRAINT "BranchLeadAssignmentCursor_branchId_organizationId_fkey"
  FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchLeadAssignmentCursor" ADD CONSTRAINT "BranchLeadAssignmentCursor_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchLeadAssignmentCursor" ADD CONSTRAINT "BranchLeadAssignmentCursor_lastAssignedUserId_organizationId_fkey"
  FOREIGN KEY ("lastAssignedUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_managerId_organizationId_fkey"
  FOREIGN KEY ("managerId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_areaId_organizationId_fkey"
  FOREIGN KEY ("areaId", "organizationId") REFERENCES "BranchArea"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OrganizationBranchNumberCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrganizationBranchNumberCounter" FORCE ROW LEVEL SECURITY;
CREATE POLICY organization_branch_number_counter_isolation ON "OrganizationBranchNumberCounter" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE ON TABLE "OrganizationBranchNumberCounter" TO crm_app;
ALTER TABLE "BranchArea" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BranchArea" FORCE ROW LEVEL SECURITY;
CREATE POLICY branch_area_organization_isolation ON "BranchArea" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "BranchArea" TO crm_app;
ALTER TABLE "BranchAreaValue" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BranchAreaValue" FORCE ROW LEVEL SECURITY;
CREATE POLICY branch_area_value_organization_isolation ON "BranchAreaValue" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "BranchAreaValue" TO crm_app;
ALTER TABLE "BranchLeadAssignmentCursor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BranchLeadAssignmentCursor" FORCE ROW LEVEL SECURITY;
CREATE POLICY branch_lead_assignment_cursor_organization_isolation ON "BranchLeadAssignmentCursor" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "BranchLeadAssignmentCursor" TO crm_app;

COMMIT;

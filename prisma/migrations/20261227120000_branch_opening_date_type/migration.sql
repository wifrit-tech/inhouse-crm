-- Both columns are optional, so existing branches keep working unchanged.
ALTER TABLE "Branch" ADD COLUMN "openingDate" DATE, ADD COLUMN "branchTypeId" TEXT;
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_branchTypeId_organizationId_fkey"
  FOREIGN KEY ("branchTypeId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Branch_organizationId_branchTypeId_idx" ON "Branch"("organizationId", "branchTypeId");

-- The first branch type for every active organization. Admins add more under Lookups.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    INSERT INTO "LookupValue" ("id", "organizationId", "category", "code", "label", "sortOrder", "isActive", "createdAt", "updatedAt")
    VALUES ('brt_' || substr(md5(org_id || ':COUNSELLOR'), 1, 24), org_id, 'branch_type', 'COUNSELLOR', 'Counsellor', 1, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT ("organizationId", "category", "code") DO NOTHING;
  END LOOP;
END $$;

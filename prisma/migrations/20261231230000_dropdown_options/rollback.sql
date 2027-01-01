-- Undoes 20261231230000_dropdown_options. Prisma never runs this file. Run it with psql as the owner of the tables
-- (crm_migrator), after putting back the code from before the migration.
-- It stops without changing anything when a lead or a payment uses an added option, or an added option that works like a
-- built-in one exists. Added exam types, exam modes, branch types and document types stay as ordinary options.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);

    IF EXISTS (SELECT 1 FROM "Lead" WHERE "organizationId" = org_id AND num_nonnulls("statusOptionId", "purposeOptionId") > 0)
      OR EXISTS (SELECT 1 FROM "ConsultancyEntry" WHERE "organizationId" = org_id AND "modeOptionId" IS NOT NULL)
      OR EXISTS (SELECT 1 FROM "LookupValue" WHERE "organizationId" = org_id AND "worksLike" IS NOT NULL)
      OR EXISTS (SELECT 1 FROM "LeadSource" WHERE "organizationId" = org_id AND "worksLike" IS NOT NULL)
    THEN
      RAISE EXCEPTION 'Added dropdown options exist in workspace %. Decide what happens to them before rolling back.', org_id;
    END IF;

    DELETE FROM "LookupValue" WHERE "organizationId" = org_id
      AND "category" IN ('lead.status', 'lead.purpose', 'payment.mode', 'lead.follow_up_type', 'lead.call_outcome', 'lead.response');
    DELETE FROM "UserPermission" WHERE "organizationId" = org_id
      AND ("permissionId" LIKE 'dropdowns:%' OR "permissionId" LIKE 'custom-fields:%' OR "permissionId" LIKE 'layouts:%' OR "permissionId" LIKE 'permissions:%');
    DELETE FROM "CustomRoleGrant" g USING "CustomRole" r WHERE r."id" = g."customRoleId" AND r."organizationId" = org_id
      AND (g."permission" LIKE 'dropdowns:%' OR g."permission" LIKE 'custom-fields:%' OR g."permission" LIKE 'layouts:%' OR g."permission" LIKE 'permissions:%');
    DELETE FROM "RoleGrant" WHERE "organizationId" = org_id
      AND ("permission" LIKE 'dropdowns:%' OR "permission" LIKE 'custom-fields:%' OR "permission" LIKE 'layouts:%' OR "permission" LIKE 'permissions:%');
  END LOOP;
  PERFORM set_config('app.organization_id', '', true);
END $$;

-- The foreign keys and indexes go with their columns.
ALTER TABLE "ConsultancyEntry" DROP COLUMN "modeOptionId";
ALTER TABLE "Lead" DROP COLUMN "statusOptionId", DROP COLUMN "purposeOptionId";
ALTER TABLE "LeadSource" DROP COLUMN "sortOrder", DROP COLUMN "worksLike";
ALTER TABLE "LookupValue" DROP COLUMN "worksLike";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261231230000_dropdown_options';
COMMIT;

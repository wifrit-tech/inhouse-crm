-- Undoes 20261231235000_admission_option_names. Prisma never runs this file. Run it with psql as the owner of the tables
-- (crm_migrator). It puts back the names that migration changed, except a name somebody has edited since.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);

    UPDATE "LookupValue" v SET "label" = a."metadata"->'oldValue'->>'label'
    FROM "AuditLog" a
    WHERE a."organizationId" = org_id AND a."action" = 'dropdown.option_renamed'
      AND a."metadata"->>'migration' = '20261231235000_admission_option_names'
      AND v."organizationId" = org_id AND v."id" = a."recordId"
      AND v."label" = a."metadata"->'newValue'->>'label';
    DELETE FROM "AuditLog" WHERE "organizationId" = org_id AND "action" = 'dropdown.option_renamed'
      AND "metadata"->>'migration' = '20261231235000_admission_option_names';
  END LOOP;
  PERFORM set_config('app.organization_id', '', true);
END $$;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261231235000_admission_option_names';
COMMIT;

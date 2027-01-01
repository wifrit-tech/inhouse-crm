-- Undoes 20270101140000_built_in_field_settings. Prisma never runs this file. Run it with psql as the owner of the table
-- (crm_migrator), after putting back the code from before the migration.
-- Only names, help texts and hiding are lost: every field shows again under its original name. Saved values are not touched.
\set ON_ERROR_STOP on
BEGIN;
DROP TABLE "BuiltInFieldSetting";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270101140000_built_in_field_settings';
COMMIT;

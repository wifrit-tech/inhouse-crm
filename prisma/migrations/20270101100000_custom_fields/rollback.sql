-- Undoes 20270101100000_custom_fields. Prisma never runs this file. Run it with psql as the owner of the tables
-- (crm_migrator), after putting back the code from before the migration.
-- It stops without changing anything when a workspace has an extra field, because its values would be lost.
\set ON_ERROR_STOP on
BEGIN;

-- The check below must see the rows of every workspace. Undone together with everything else when it stops.
ALTER TABLE "CustomField" NO FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "CustomField") THEN
    RAISE EXCEPTION 'Custom fields exist. Decide what happens to them before rolling back.';
  END IF;
END $$;

DROP TABLE "CustomFieldValue";
DROP TABLE "CustomField";
DROP TYPE "CustomFieldType";
DROP TYPE "CustomFieldForm";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270101100000_custom_fields';
COMMIT;

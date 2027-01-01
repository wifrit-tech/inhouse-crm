-- Undoes 20270101180000_page_layouts. Prisma never runs this file. Run it with psql as the owner of the table
-- (crm_migrator), after putting back the code from before the migration.
--
-- WHAT IS LOST: every layout of Settings > Layouts, drafts and published ones, for all pages. Every list shows its original
-- columns again. Nothing else is touched: no lead, student, application, payment, custom field or saved value, and the
-- history keeps its entries about layouts.
--
-- ON THE LIVE DATABASE A BACKUP IS REQUIRED FIRST. The layouts cannot be brought back without it. Take a full backup with
-- pg_dump, check that it restores into an empty database, and only then run this file.
\set ON_ERROR_STOP on
BEGIN;
DROP TABLE "PageLayout";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270101180000_page_layouts';
COMMIT;

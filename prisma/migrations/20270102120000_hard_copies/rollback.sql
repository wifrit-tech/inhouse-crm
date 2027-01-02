-- Undoes 20270102120000_hard_copies. Prisma never runs this file. Run it with psql as the owner of the table
-- (crm_migrator), after putting back the code from before the migration.
--
-- WHAT IS LOST: every record of a received or returned paper document, with its rack, dates, names and reasons. Nothing else
-- is touched: no student, soft copy, college or application. Permissions for Hard Copy that an Admin gave to people or custom
-- roles stay behind. Without the code they open nothing.
--
-- ON THE LIVE DATABASE A BACKUP IS REQUIRED FIRST. The records cannot be brought back without it. Take a full backup with
-- pg_dump, check that it restores into an empty database, and only then run this file.
\set ON_ERROR_STOP on
BEGIN;
DROP TABLE "HardCopyReceipt";
DROP TYPE "HardCopyDocument";
DROP TYPE "HardCopyRemoval";
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    DELETE FROM "RoleGrant"
    WHERE "organizationId" = org_id AND "role" = 'CRM_ORGANIZATION_ADMIN'
      AND "permission" IN ('hard-copies:read', 'hard-copies:manage', 'hard-copies:export');
  END LOOP;
END $$;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270102120000_hard_copies';
COMMIT;

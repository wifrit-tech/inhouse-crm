-- Undoes 20270102180000_document_handovers. Prisma never runs this file. Run it with psql as the owner of the tables
-- (crm_migrator), after putting back the code from before the migration.
--
-- WHAT IS LOST: every handover with its receipt number, names, date and the link to both signatures. The papers stay marked
-- as returned, with the receipt number in their reason. The signature images stay in Cloudinary. Permissions for Document
-- Handover that an Admin gave to people or custom roles stay behind. Without the code they open nothing.
--
-- ON THE LIVE DATABASE A BACKUP IS REQUIRED FIRST. The records cannot be brought back without it. Take a full backup with
-- pg_dump, check that it restores into an empty database, and only then run this file.
\set ON_ERROR_STOP on
BEGIN;
DROP POLICY hard_copy_receipt_handed_over_is_final ON "HardCopyReceipt";
ALTER TABLE "HardCopyReceipt" DROP CONSTRAINT "HardCopyReceipt_handover_check";
-- Also removes the foreign key, the index and the right of crm_app on the column.
ALTER TABLE "HardCopyReceipt" DROP COLUMN "handoverId";
DROP TABLE "DocumentHandover";
DROP TYPE "HandoverRelation";
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    DELETE FROM "RoleGrant"
    WHERE "organizationId" = org_id AND "role" = 'CRM_ORGANIZATION_ADMIN'
      AND "permission" IN ('document-handovers:read', 'document-handovers:manage');
  END LOOP;
END $$;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270102180000_document_handovers';
COMMIT;

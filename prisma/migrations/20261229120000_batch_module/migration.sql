-- Batch module, used by INTERNAL workspaces only. Every column is an addition with a safe default or no value, and the
-- two loosened columns keep their data, so existing batches keep working. No row is deleted.
CREATE TYPE "BatchFlyStatus" AS ENUM ('NOT_FLY', 'FLY');

ALTER TABLE "Batch"
  ADD COLUMN "batchNo" TEXT,
  ADD COLUMN "collegeId" TEXT,
  ADD COLUMN "managedById" TEXT,
  ADD COLUMN "flyStatus" "BatchFlyStatus" NOT NULL DEFAULT 'NOT_FLY',
  ALTER COLUMN "destination" DROP NOT NULL,
  ALTER COLUMN "capacity" DROP NOT NULL,
  ADD CONSTRAINT "Batch_collegeId_organizationId_fkey" FOREIGN KEY ("collegeId", "organizationId") REFERENCES "College"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Batch_managedById_organizationId_fkey" FOREIGN KEY ("managedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Batch_organizationId_batchNo_key" ON "Batch"("organizationId", "batchNo");
CREATE INDEX "Batch_organizationId_collegeId_idx" ON "Batch"("organizationId", "collegeId");
CREATE INDEX "Batch_organizationId_managedById_idx" ON "Batch"("organizationId", "managedById");

ALTER TABLE "BatchStudent" ADD COLUMN "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "BatchStudent_organizationId_batchId_cancelledAt_idx" ON "BatchStudent"("organizationId", "batchId", "cancelledAt");

ALTER TABLE "CollegeApplication"
  ADD COLUMN "invitationEntryDate" DATE,
  ADD COLUMN "visaValidityDays" INTEGER;

-- Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);

    UPDATE "BatchStudent" SET "assignedAt" = "createdAt" WHERE "organizationId" = org_id;

    -- Organization Admins of INTERNAL workspaces get the new batch permissions.
    INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
    SELECT gen_random_uuid()::text, o."id", 'CRM_ORGANIZATION_ADMIN', batch_permissions.permission, 'ALL'
    FROM "Organization" o
    CROSS JOIN (VALUES
      ('batches:create'), ('batches:edit'), ('batches:delete'), ('batches:add-students'),
      ('batches:remove-students'), ('batches:apply'), ('batches:export')
    ) AS batch_permissions(permission)
    WHERE o."id" = org_id AND o."workspaceType" = 'INTERNAL'
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;

    -- batches:read now opens the module, so nobody else may hold it through a built-in role.
    -- An Organization Admin grants it to each employee who needs it. Individual permissions are not changed.
    UPDATE "RoleGrant" g SET "scope" = 'NONE'
    FROM "Organization" o
    WHERE g."organizationId" = org_id AND o."id" = org_id AND o."workspaceType" = 'INTERNAL'
      AND g."permission" = 'batches:read' AND g."role" <> 'CRM_ORGANIZATION_ADMIN' AND g."scope" <> 'NONE';
  END LOOP;
END $$;

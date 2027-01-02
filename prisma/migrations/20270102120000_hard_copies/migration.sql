-- Hard Copy: the paper documents the office received from registered students of an INTERNAL workspace.
-- Adds one empty table and three permissions. No existing table, column, index or row changes.
-- rollback.sql in this folder undoes it. Take a backup first.
CREATE TYPE "HardCopyDocument" AS ENUM ('PASSPORT', 'TEN_MARKSHEET', 'TWELFTH_MARKSHEET', 'AADHAAR', 'PASSPORT_SIZE_PHOTO');
CREATE TYPE "HardCopyRemoval" AS ENUM ('RETURNED', 'MISTAKE');

CREATE TABLE "HardCopyReceipt" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "document" "HardCopyDocument" NOT NULL,
  "receivedOn" DATE NOT NULL,
  -- Each college is a rack. Empty when the student has not chosen a college.
  "rackCollegeId" TEXT,
  "receivedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Filled together when the mark is taken away. The row stays as history.
  "removedAt" TIMESTAMP(3),
  "removedById" TEXT,
  "removal" "HardCopyRemoval",
  "removeReason" VARCHAR(500),
  CONSTRAINT "HardCopyReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HardCopyReceipt_removal_check" CHECK (num_nonnulls("removedAt", "removedById", "removal", "removeReason") IN (0, 4) AND "removeReason" !~ '^\s*$'),
  CONSTRAINT "HardCopyReceipt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "HardCopyReceipt_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "HardCopyReceipt_rackCollegeId_organizationId_fkey" FOREIGN KEY ("rackCollegeId", "organizationId") REFERENCES "College"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "HardCopyReceipt_receivedById_organizationId_fkey" FOREIGN KEY ("receivedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "HardCopyReceipt_removedById_organizationId_fkey" FOREIGN KEY ("removedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "HardCopyReceipt_id_organizationId_key" ON "HardCopyReceipt"("id", "organizationId");
CREATE INDEX "HardCopyReceipt_organizationId_studentId_idx" ON "HardCopyReceipt"("organizationId", "studentId");
-- A paper is with us once, even when two people save at the same moment.
CREATE UNIQUE INDEX "HardCopyReceipt_active_unique" ON "HardCopyReceipt"("organizationId", "studentId", "document") WHERE ("removedAt" IS NULL);

ALTER TABLE "HardCopyReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "HardCopyReceipt" FORCE ROW LEVEL SECURITY;
CREATE POLICY hard_copy_receipt_isolation ON "HardCopyReceipt" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

-- The app can never delete a row or change what was received. It can move the papers to another rack or take the mark away.
REVOKE ALL ON TABLE "HardCopyReceipt" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "HardCopyReceipt" TO crm_app;
GRANT UPDATE ("rackCollegeId", "removedAt", "removedById", "removal", "removeReason") ON TABLE "HardCopyReceipt" TO crm_app;

-- Only the Organization Admin of INTERNAL workspaces gets the permissions. Nobody else gets access until an Admin gives it.
-- Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
    SELECT gen_random_uuid()::text, o."id", 'CRM_ORGANIZATION_ADMIN', p.permission, 'ALL'
    FROM "Organization" o
    CROSS JOIN (VALUES ('hard-copies:read'), ('hard-copies:manage'), ('hard-copies:export')) AS p(permission)
    WHERE o."id" = org_id AND o."workspaceType" = 'INTERNAL'
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
  END LOOP;
END $$;

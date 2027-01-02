-- Document Handover: papers go back to the student against the signatures of the student and a parent. INTERNAL workspaces.
-- Adds one empty table, one empty column on "HardCopyReceipt" and two permissions. No existing row changes.
-- rollback.sql in this folder undoes it. Take a backup first. Deploy the code together with it: the earlier code can no
-- longer mark a paper as returned.
CREATE TYPE "HandoverRelation" AS ENUM ('FATHER', 'MOTHER');

CREATE TABLE "DocumentHandover" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "receiptNo" VARCHAR(20) NOT NULL,
  "requestId" UUID NOT NULL,
  "handedOverOn" DATE NOT NULL,
  "handedOverById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- The names of that day, so an old receipt never changes.
  "studentName" TEXT NOT NULL,
  "staffName" TEXT NOT NULL,
  "rackName" TEXT,
  "parentName" VARCHAR(100) NOT NULL,
  "parentRelation" "HandoverRelation" NOT NULL,
  "studentSignatureKey" TEXT NOT NULL,
  "studentSignatureHash" CHAR(64) NOT NULL,
  "parentSignatureKey" TEXT NOT NULL,
  "parentSignatureHash" CHAR(64) NOT NULL,
  CONSTRAINT "DocumentHandover_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentHandover_signatures_check" CHECK ("parentName" !~ '^\s*$'
    AND "studentSignatureKey" <> '' AND "parentSignatureKey" <> '' AND "studentSignatureKey" <> "parentSignatureKey"
    AND "studentSignatureHash" ~ '^[0-9a-f]{64}$' AND "parentSignatureHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "DocumentHandover_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentHandover_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentHandover_handedOverById_organizationId_fkey" FOREIGN KEY ("handedOverById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DocumentHandover_id_organizationId_key" ON "DocumentHandover"("id", "organizationId");
CREATE UNIQUE INDEX "DocumentHandover_organizationId_receiptNo_key" ON "DocumentHandover"("organizationId", "receiptNo");
CREATE UNIQUE INDEX "DocumentHandover_organizationId_requestId_key" ON "DocumentHandover"("organizationId", "requestId");
CREATE INDEX "DocumentHandover_organizationId_studentId_idx" ON "DocumentHandover"("organizationId", "studentId");
CREATE INDEX "DocumentHandover_organizationId_createdAt_idx" ON "DocumentHandover"("organizationId", "createdAt");

ALTER TABLE "HardCopyReceipt" ADD COLUMN "handoverId" TEXT;
ALTER TABLE "HardCopyReceipt" ADD CONSTRAINT "HardCopyReceipt_handoverId_organizationId_fkey"
  FOREIGN KEY ("handoverId", "organizationId") REFERENCES "DocumentHandover"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "HardCopyReceipt_organizationId_handoverId_idx" ON "HardCopyReceipt"("organizationId", "handoverId");
-- From now on a paper is returned only with a handover, and only a returned paper has one. NOT VALID: papers that were
-- returned before this migration have no handover, and stay as they are.
ALTER TABLE "HardCopyReceipt" ADD CONSTRAINT "HardCopyReceipt_handover_check"
  CHECK (("removal" IS NOT DISTINCT FROM 'RETURNED'::"HardCopyRemoval") = ("handoverId" IS NOT NULL)) NOT VALID;

ALTER TABLE "DocumentHandover" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DocumentHandover" FORCE ROW LEVEL SECURITY;
CREATE POLICY document_handover_isolation ON "DocumentHandover" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
-- Papers that were handed over can never be changed again. This only narrows the existing policy of the table.
CREATE POLICY hard_copy_receipt_handed_over_is_final ON "HardCopyReceipt" AS RESTRICTIVE FOR UPDATE
  USING ("handoverId" IS NULL) WITH CHECK (true);

-- The app can add a handover and read it, and never change or delete one.
REVOKE ALL ON TABLE "DocumentHandover" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "DocumentHandover" TO crm_app;
GRANT UPDATE ("handoverId") ON TABLE "HardCopyReceipt" TO crm_app;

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
    CROSS JOIN (VALUES ('document-handovers:read'), ('document-handovers:manage')) AS p(permission)
    WHERE o."id" = org_id AND o."workspaceType" = 'INTERNAL'
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
  END LOOP;
END $$;

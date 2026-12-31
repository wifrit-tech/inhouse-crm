-- Two-level document verification for INTERNAL workspaces. No file, document or earlier decision is deleted.
-- Documents that were approved once need the second approval, so they move to Pending V2.
CREATE TYPE "StudentDocumentVerification" AS ENUM ('PENDING_V1', 'REJECTED_V1', 'PENDING_V2', 'REJECTED_V2', 'VERIFIED');
CREATE TYPE "StudentDocumentAction" AS ENUM ('UPLOADED', 'APPROVED', 'REJECTED');

ALTER TABLE "StudentDocument"
  ADD COLUMN "verification" "StudentDocumentVerification",
  ADD COLUMN "replacedAt" TIMESTAMP(3);
CREATE INDEX "StudentDocument_organizationId_verification_createdAt_idx" ON "StudentDocument"("organizationId", "verification", "createdAt");

CREATE TABLE "StudentDocumentEvent" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "action" "StudentDocumentAction" NOT NULL,
  "level" INTEGER,
  "remarks" TEXT,
  "actorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentDocumentEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StudentDocumentEvent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocumentEvent_studentId_organizationId_fkey"
    FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocumentEvent_documentId_organizationId_fkey"
    FOREIGN KEY ("documentId", "organizationId") REFERENCES "StudentDocument"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocumentEvent_actorId_organizationId_fkey"
    FOREIGN KEY ("actorId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- An upload has no level, a decision has one, and a rejection always has its reason.
  CONSTRAINT "StudentDocumentEvent_action_check" CHECK (
    CASE WHEN "action" = 'UPLOADED' THEN "level" IS NULL
      ELSE "level" IS NOT NULL AND "level" IN (1, 2) AND ("action" <> 'REJECTED' OR btrim(coalesce("remarks", '')) <> '') END)
);
CREATE UNIQUE INDEX "StudentDocumentEvent_id_organizationId_key" ON "StudentDocumentEvent"("id", "organizationId");
CREATE INDEX "StudentDocumentEvent_organizationId_studentId_createdAt_idx" ON "StudentDocumentEvent"("organizationId", "studentId", "createdAt");
CREATE INDEX "StudentDocumentEvent_organizationId_documentId_level_idx" ON "StudentDocumentEvent"("organizationId", "documentId", "level");

ALTER TABLE "StudentDocumentEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentDocumentEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY student_document_event_isolation ON "StudentDocumentEvent" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
REVOKE ALL ON TABLE "StudentDocumentEvent" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "StudentDocumentEvent" TO crm_app;

-- Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM "Organization" WHERE "id" = org_id AND "workspaceType" = 'INTERNAL');

    -- The older screens still read these statuses, so they are kept in step with the verification.
    INSERT INTO "LookupValue" ("id", "organizationId", "category", "code", "label", "sortOrder", "isActive", "systemKey", "isRequired", "createdAt", "updatedAt")
    SELECT 'sds_' || substr(md5(org_id || ':' || d.code), 1, 24), org_id, 'student_document_status', d.code, d.label, d.sort_order, true, d.code, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM (VALUES ('VERIFIED', 'Verified', 2), ('REJECTED', 'Rejected', 3), ('UPLOADED', 'Uploaded', 4), ('UNDER_REVIEW', 'Under Review', 5)) AS d(code, label, sort_order)
    ON CONFLICT ("organizationId", "category", "code") DO NOTHING;

    -- Admission letters uploaded by staff are not documents to verify, so they stay empty.
    UPDATE "StudentDocument" d SET "verification" = CASE
      WHEN st.code IN ('VERIFIED', 'APPROVED') THEN 'PENDING_V2'
      WHEN st.code IN ('REJECTED', 'RE_UPLOAD_REQUIRED') THEN 'REJECTED_V1'
      ELSE 'PENDING_V1' END::"StudentDocumentVerification"
    FROM (
      SELECT x."id", s."code" FROM "StudentDocument" x
      LEFT JOIN "LookupValue" s ON s."id" = x."statusId" AND s."organizationId" = x."organizationId"
      LEFT JOIN "LookupValue" t ON t."id" = x."docTypeId" AND t."organizationId" = x."organizationId"
      LEFT JOIN "User" u ON u."id" = x."uploadedById" AND u."organizationId" = x."organizationId"
      WHERE x."organizationId" = org_id AND (t."code" IS DISTINCT FROM 'ADMISSION_LETTER' OR u."role" = 'STUDENT')
    ) st
    WHERE d."id" = st."id" AND d."organizationId" = org_id;

    -- The newest file of a type is the current one. A translation has its own versions, and a file without a type replaces nothing.
    UPDATE "StudentDocument" d SET "replacedAt" = n."nextAt"
    FROM (
      SELECT "id", lead("createdAt") OVER (PARTITION BY "studentId", "docTypeId", "kind" = 'TRANSLATION' ORDER BY "createdAt", "id") AS "nextAt"
      FROM "StudentDocument" WHERE "organizationId" = org_id AND "docTypeId" IS NOT NULL AND "verification" IS NOT NULL
    ) n
    WHERE d."id" = n."id" AND d."organizationId" = org_id AND n."nextAt" IS NOT NULL;

    INSERT INTO "StudentDocumentEvent" ("id", "organizationId", "studentId", "documentId", "action", "actorId", "createdAt")
    SELECT 'legacy_up_' || d."id", org_id, d."studentId", d."id", 'UPLOADED', d."uploadedById", d."createdAt"
    FROM "StudentDocument" d WHERE d."organizationId" = org_id AND d."verification" IS NOT NULL;
    INSERT INTO "StudentDocumentEvent" ("id", "organizationId", "studentId", "documentId", "action", "level", "remarks", "actorId", "createdAt")
    SELECT 'legacy_v1_' || d."id", org_id, d."studentId", d."id",
      CASE WHEN d."verification" = 'PENDING_V2' THEN 'APPROVED' ELSE 'REJECTED' END::"StudentDocumentAction", 1,
      CASE WHEN d."verification" = 'PENDING_V2' THEN d."remarks"
        ELSE coalesce(nullif(btrim(d."rejectReason"), ''), nullif(btrim(d."remarks"), ''), 'No reason was recorded.') END,
      d."reviewedById", coalesce(d."reviewedAt", d."updatedAt")
    FROM "StudentDocument" d WHERE d."organizationId" = org_id AND d."verification" IN ('PENDING_V2', 'REJECTED_V1');

    UPDATE "StudentDocument" d SET "statusId" = s."id"
    FROM "LookupValue" s
    WHERE d."organizationId" = org_id AND d."verification" = 'PENDING_V2' AND d."replacedAt" IS NULL
      AND s."organizationId" = org_id AND s."category" = 'student_document_status' AND s."code" = 'UNDER_REVIEW';

    -- Only the Organization Admin gets the new permissions, and gives them to others.
    INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
    SELECT gen_random_uuid()::text, org_id, 'CRM_ORGANIZATION_ADMIN', p.permission, 'ALL'
    FROM (VALUES ('documents:verify-1'), ('documents:verify-2'), ('documents:view-hiv')) AS p(permission)
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
  END LOOP;
END $$;

-- One current file for each student, type and kind, even when two uploads arrive together. Prisma's schema cannot show this index.
CREATE UNIQUE INDEX "StudentDocument_current_unique" ON "StudentDocument"("organizationId", "studentId", "docTypeId", ("kind" = 'TRANSLATION'))
  WHERE "verification" IS NOT NULL AND "replacedAt" IS NULL;

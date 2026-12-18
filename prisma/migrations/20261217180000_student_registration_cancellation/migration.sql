ALTER TABLE "Student"
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "cancelledById" TEXT,
  ADD COLUMN "cancelReason" TEXT;

ALTER TABLE "Student"
  ADD CONSTRAINT "Student_cancelledById_organizationId_fkey"
  FOREIGN KEY ("cancelledById", "organizationId")
  REFERENCES "User"("id", "organizationId")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

ALTER TABLE "Student"
  ADD CONSTRAINT "Student_cancellation_fields_check"
  CHECK (
    ("cancelledAt" IS NULL AND "cancelledById" IS NULL AND "cancelReason" IS NULL)
    OR
    ("cancelledAt" IS NOT NULL
      AND "cancelledById" IS NOT NULL
      AND "cancelReason" IS NOT NULL
      AND btrim("cancelReason") <> '')
  );

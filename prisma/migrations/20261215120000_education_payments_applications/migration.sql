CREATE TYPE "PaymentStage" AS ENUM ('REGISTRATION', 'REMAINING');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

CREATE TABLE "Payment" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "stage" "PaymentStage" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "paidOn" TIMESTAMP(3),
  "utr" TEXT,
  "proofFileKey" TEXT NOT NULL,
  "attemptNo" INTEGER NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "verifiedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Payment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Payment_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Payment_studentId_organizationId_fkey"
    FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Payment_verifiedById_organizationId_fkey"
    FOREIGN KEY ("verifiedById", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Payment_id_organizationId_key" ON "Payment"("id", "organizationId");
CREATE UNIQUE INDEX "Payment_organizationId_studentId_stage_attemptNo_key"
  ON "Payment"("organizationId", "studentId", "stage", "attemptNo");
CREATE INDEX "Payment_organizationId_studentId_status_idx"
  ON "Payment"("organizationId", "studentId", "status");

CREATE TABLE "CollegeApplication" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "collegeId" TEXT NOT NULL,
  "preference" INTEGER NOT NULL,
  "assignedToId" TEXT,
  "statusId" TEXT,
  "letterFileKey" TEXT,
  "letterReceivedAt" TIMESTAMP(3),
  "examTypeId" TEXT,
  "examAt" TIMESTAMP(3),
  "examModeId" TEXT,
  "examStatusId" TEXT,
  "examResult" TEXT,
  "invitationStatusId" TEXT,
  "invitationFileKey" TEXT,
  "visaStatusId" TEXT,
  "visaFileKey" TEXT,
  "remarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CollegeApplication_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CollegeApplication_preference_check" CHECK ("preference" IN (1, 2)),
  CONSTRAINT "CollegeApplication_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_studentId_organizationId_fkey"
    FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_collegeId_organizationId_fkey"
    FOREIGN KEY ("collegeId", "organizationId") REFERENCES "College"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_assignedToId_organizationId_fkey"
    FOREIGN KEY ("assignedToId", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_statusId_organizationId_fkey"
    FOREIGN KEY ("statusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_examTypeId_organizationId_fkey"
    FOREIGN KEY ("examTypeId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_examModeId_organizationId_fkey"
    FOREIGN KEY ("examModeId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_examStatusId_organizationId_fkey"
    FOREIGN KEY ("examStatusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_invitationStatusId_organizationId_fkey"
    FOREIGN KEY ("invitationStatusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplication_visaStatusId_organizationId_fkey"
    FOREIGN KEY ("visaStatusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CollegeApplication_id_organizationId_key"
  ON "CollegeApplication"("id", "organizationId");
CREATE UNIQUE INDEX "CollegeApplication_organizationId_studentId_collegeId_key"
  ON "CollegeApplication"("organizationId", "studentId", "collegeId");
CREATE UNIQUE INDEX "CollegeApplication_organizationId_studentId_preference_key"
  ON "CollegeApplication"("organizationId", "studentId", "preference");
CREATE INDEX "CollegeApplication_organizationId_assignedToId_statusId_idx"
  ON "CollegeApplication"("organizationId", "assignedToId", "statusId");

ALTER TABLE "Payment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Payment" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_organization_isolation ON "Payment"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Payment" TO crm_app;

ALTER TABLE "CollegeApplication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CollegeApplication" FORCE ROW LEVEL SECURITY;
CREATE POLICY college_application_organization_isolation ON "CollegeApplication"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "CollegeApplication" TO crm_app;

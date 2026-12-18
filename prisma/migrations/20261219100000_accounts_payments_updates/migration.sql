-- AlterTable
ALTER TABLE "LookupValue" ADD COLUMN     "behavior" TEXT,
ADD COLUMN     "isSystem" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "amountDue" DECIMAL(12,2),
ADD COLUMN     "amountPaid" DECIMAL(12,2),
ADD COLUMN     "rejectionReason" TEXT,
ADD COLUMN     "stageLookupId" TEXT,
ADD COLUMN     "statusLookupId" TEXT;

-- CreateTable
CREATE TABLE "PaymentProof" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentVerification" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "decisionId" TEXT NOT NULL,
    "utr" TEXT,
    "remarks" TEXT,
    "decidedById" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentLedger" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "totalDue" DECIMAL(12,2) NOT NULL,
    "totalPaid" DECIMAL(12,2) NOT NULL,
    "outstanding" DECIMAL(12,2) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentUpdate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "applicationId" TEXT,
    "typeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "fileRef" TEXT,
    "visibleToStudent" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentProof_organizationId_idx" ON "PaymentProof"("organizationId");

-- CreateIndex
CREATE INDEX "PaymentProof_organizationId_paymentId_idx" ON "PaymentProof"("organizationId", "paymentId");

-- CreateIndex
CREATE INDEX "PaymentVerification_organizationId_idx" ON "PaymentVerification"("organizationId");

-- CreateIndex
CREATE INDEX "PaymentVerification_organizationId_paymentId_decidedAt_idx" ON "PaymentVerification"("organizationId", "paymentId", "decidedAt");

-- CreateIndex
CREATE INDEX "PaymentLedger_organizationId_idx" ON "PaymentLedger"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentLedger_organizationId_studentId_stageId_key" ON "PaymentLedger"("organizationId", "studentId", "stageId");

-- CreateIndex
CREATE INDEX "StudentUpdate_organizationId_idx" ON "StudentUpdate"("organizationId");

-- CreateIndex
CREATE INDEX "StudentUpdate_organizationId_studentId_createdAt_idx" ON "StudentUpdate"("organizationId", "studentId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Payment_organizationId_status_idx" ON "Payment"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Payment_organizationId_stage_idx" ON "Payment"("organizationId", "stage");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_statusLookupId_organizationId_fkey" FOREIGN KEY ("statusLookupId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_stageLookupId_organizationId_fkey" FOREIGN KEY ("stageLookupId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProof" ADD CONSTRAINT "PaymentProof_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProof" ADD CONSTRAINT "PaymentProof_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "Payment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProof" ADD CONSTRAINT "PaymentProof_uploadedById_organizationId_fkey" FOREIGN KEY ("uploadedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentVerification" ADD CONSTRAINT "PaymentVerification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentVerification" ADD CONSTRAINT "PaymentVerification_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "Payment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentVerification" ADD CONSTRAINT "PaymentVerification_decidedById_organizationId_fkey" FOREIGN KEY ("decidedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentVerification" ADD CONSTRAINT "PaymentVerification_decisionId_organizationId_fkey" FOREIGN KEY ("decisionId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLedger" ADD CONSTRAINT "PaymentLedger_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLedger" ADD CONSTRAINT "PaymentLedger_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLedger" ADD CONSTRAINT "PaymentLedger_stageId_organizationId_fkey" FOREIGN KEY ("stageId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentUpdate" ADD CONSTRAINT "StudentUpdate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentUpdate" ADD CONSTRAINT "StudentUpdate_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentUpdate" ADD CONSTRAINT "StudentUpdate_applicationId_organizationId_fkey" FOREIGN KEY ("applicationId", "organizationId") REFERENCES "CollegeApplication"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentUpdate" ADD CONSTRAINT "StudentUpdate_createdById_organizationId_fkey" FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentUpdate" ADD CONSTRAINT "StudentUpdate_typeId_organizationId_fkey" FOREIGN KEY ("typeId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "Payment" SET
  "amountDue" = "amount",
  "amountPaid" = CASE WHEN "status" = 'VERIFIED' THEN "amount" END,
  "rejectionReason" = CASE WHEN "status" = 'REJECTED' THEN "remarks" END;
ALTER TABLE "PaymentProof" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentProof" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_proof_organization_isolation ON "PaymentProof"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PaymentProof" TO crm_app;

ALTER TABLE "PaymentVerification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentVerification" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_verification_select_organization ON "PaymentVerification"
  FOR SELECT USING ("organizationId" = public.crm_current_organization_id());
CREATE POLICY payment_verification_insert_organization ON "PaymentVerification"
  FOR INSERT WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT ON TABLE "PaymentVerification" TO crm_app;

ALTER TABLE "PaymentLedger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentLedger" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_ledger_organization_isolation ON "PaymentLedger"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PaymentLedger" TO crm_app;

ALTER TABLE "StudentUpdate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentUpdate" FORCE ROW LEVEL SECURITY;
CREATE POLICY student_update_organization_isolation ON "StudentUpdate"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentUpdate" TO crm_app;
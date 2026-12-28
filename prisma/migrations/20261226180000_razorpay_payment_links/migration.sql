CREATE TYPE "PaymentLinkStatus" AS ENUM ('CREATING', 'ACTIVE', 'PAID', 'EXPIRED', 'CANCELLED', 'FAILED', 'REVIEW');

CREATE TABLE "PaymentLink" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "stage" "PaymentStage" NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "status" "PaymentLinkStatus" NOT NULL DEFAULT 'CREATING',
  "razorpayLinkId" TEXT,
  "razorpayPaymentId" TEXT,
  "shortUrl" TEXT,
  "reviewReason" TEXT,
  "paymentId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastCheckedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentLink_amount_check" CHECK ("amount" >= 1),
  CONSTRAINT "PaymentLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentLink_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentLink_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "Payment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentLink_createdById_organizationId_fkey" FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PaymentLink_razorpayLinkId_key" ON "PaymentLink"("razorpayLinkId");
CREATE UNIQUE INDEX "PaymentLink_id_organizationId_key" ON "PaymentLink"("id", "organizationId");
CREATE UNIQUE INDEX "PaymentLink_paymentId_organizationId_key" ON "PaymentLink"("paymentId", "organizationId");
CREATE UNIQUE INDEX "PaymentLink_one_active_per_student_stage" ON "PaymentLink"("organizationId", "studentId", "stage") WHERE "status" IN ('CREATING', 'ACTIVE');
CREATE INDEX "PaymentLink_organizationId_studentId_createdAt_idx" ON "PaymentLink"("organizationId", "studentId", "createdAt");
CREATE INDEX "PaymentLink_organizationId_status_lastCheckedAt_idx" ON "PaymentLink"("organizationId", "status", "lastCheckedAt");

ALTER TABLE "PaymentLink" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentLink" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_link_isolation ON "PaymentLink" FOR ALL USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

GRANT SELECT, INSERT, UPDATE ON TABLE "PaymentLink" TO crm_app;

-- Registration fee in parts: the accounts that receive it, and one row for every attempt to pay.
-- Adds two tables and one column. No existing payment or payment link changes.
CREATE TYPE "PaymentAccountKind" AS ENUM ('RAZORPAY', 'BANK');
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('STARTED', 'PROCESSING', 'SUBMITTED', 'PAID', 'FAILED', 'CLOSED', 'REVIEW');

CREATE TABLE "PaymentReceivingAccount" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "kind" "PaymentAccountKind" NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "accountHolder" VARCHAR(120),
  "bankName" VARCHAR(120),
  "accountNumber" VARCHAR(34),
  "ifsc" VARCHAR(11),
  "upiId" VARCHAR(120),
  "qrFileKey" TEXT,
  -- The most it may receive in one day, by the Indian calendar.
  "dailyLimit" DECIMAL(12,2),
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentReceivingAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentReceivingAccount_name_check" CHECK (btrim("name") <> ''),
  CONSTRAINT "PaymentReceivingAccount_limit_check" CHECK ("dailyLimit" IS NULL OR "dailyLimit" > 0),
  -- An account without a limit, or a bank account nobody could pay into, cannot be switched on.
  CONSTRAINT "PaymentReceivingAccount_active_check" CHECK (NOT "isActive" OR ("dailyLimit" IS NOT NULL AND (
    "kind" = 'RAZORPAY' OR "upiId" IS NOT NULL OR ("accountNumber" IS NOT NULL AND "ifsc" IS NOT NULL)))),
  CONSTRAINT "PaymentReceivingAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PaymentReceivingAccount_id_organizationId_key" ON "PaymentReceivingAccount"("id", "organizationId");
CREATE INDEX "PaymentReceivingAccount_organizationId_sortOrder_idx" ON "PaymentReceivingAccount"("organizationId", "sortOrder");
CREATE UNIQUE INDEX "PaymentReceivingAccount_one_razorpay" ON "PaymentReceivingAccount"("organizationId") WHERE "kind" = 'RAZORPAY';

-- STARTED: the student was shown where to pay. PROCESSING: Razorpay is waiting for the bank. SUBMITTED: Accounts must check the receipt.
-- CLOSED: nothing was paid in time. REVIEW: money arrived that could not be counted.
CREATE TABLE "PaymentAttempt" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  -- Attempts for the same payment share it, so an account that failed is not offered again.
  "groupId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'STARTED',
  "failReason" VARCHAR(500),
  "reviewReason" VARCHAR(60),
  "razorpayOrderId" TEXT,
  "razorpayPaymentId" TEXT,
  "reference" VARCHAR(100),
  "paymentId" TEXT,
  -- The day in India whose account limit this amount uses once it is submitted or paid. Open attempts always count.
  "countedOn" DATE NOT NULL,
  "lastCheckedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentAttempt_amount_check" CHECK ("amount" >= 1),
  CONSTRAINT "PaymentAttempt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentAttempt_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentAttempt_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "PaymentReceivingAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentAttempt_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "Payment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PaymentAttempt_id_organizationId_key" ON "PaymentAttempt"("id", "organizationId");
CREATE UNIQUE INDEX "PaymentAttempt_paymentId_organizationId_key" ON "PaymentAttempt"("paymentId", "organizationId");
-- A student has one payment under way at a time.
CREATE UNIQUE INDEX "PaymentAttempt_one_open_per_student" ON "PaymentAttempt"("organizationId", "studentId") WHERE "status" IN ('STARTED', 'PROCESSING');
-- A Razorpay order is counted once, however often it is reported.
CREATE UNIQUE INDEX "PaymentAttempt_order_settled_once" ON "PaymentAttempt"("razorpayOrderId") WHERE "status" IN ('PAID', 'REVIEW') AND "razorpayOrderId" IS NOT NULL;
CREATE INDEX "PaymentAttempt_organizationId_studentId_createdAt_idx" ON "PaymentAttempt"("organizationId", "studentId", "createdAt");
CREATE INDEX "PaymentAttempt_organizationId_accountId_countedOn_idx" ON "PaymentAttempt"("organizationId", "accountId", "countedOn");
CREATE INDEX "PaymentAttempt_organizationId_status_lastCheckedAt_idx" ON "PaymentAttempt"("organizationId", "status", "lastCheckedAt");
CREATE INDEX "PaymentAttempt_organizationId_razorpayOrderId_idx" ON "PaymentAttempt"("organizationId", "razorpayOrderId");

-- Set once, when the registration fee is complete. The next steps (Admission, Batch, Consultancy) open from it.
ALTER TABLE "Student" ADD COLUMN "registrationCompletedAt" TIMESTAMP(3);

ALTER TABLE "PaymentReceivingAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentReceivingAccount" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_receiving_account_isolation ON "PaymentReceivingAccount" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "PaymentAttempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PaymentAttempt" FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_attempt_isolation ON "PaymentAttempt" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

-- The app can never delete an account or an attempt.
REVOKE ALL ON TABLE "PaymentReceivingAccount", "PaymentAttempt" FROM crm_app;
GRANT SELECT, INSERT, UPDATE ON TABLE "PaymentReceivingAccount", "PaymentAttempt" TO crm_app;

-- Students whose registration was already confirmed keep every step that is open for them, whatever amount they paid.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    UPDATE "Student" s SET "registrationCompletedAt" = paid."at"
    FROM (
      SELECT p."studentId", min(coalesce(p."verifiedAt", p."createdAt")) AS "at"
      FROM "Payment" p
      WHERE p."organizationId" = org_id AND p."stage" = 'REGISTRATION' AND p."status" = 'VERIFIED'
      GROUP BY p."studentId"
    ) paid
    WHERE s."id" = paid."studentId" AND s."organizationId" = org_id;
  END LOOP;
END $$;

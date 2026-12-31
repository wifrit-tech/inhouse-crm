-- Refunds: what happens to registration money above the fee. Adds one table. No existing row changes.
-- A row is one decision of the Organization Admin, and Accounts completes it once. The extra amount itself is never
-- stored as a total: it is calculated from the verified payments and the completed rows.
CREATE TYPE "StudentRefundDecision" AS ENUM ('REFUND', 'KEEP');

CREATE TABLE "StudentRefund" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "decision" "StudentRefundDecision" NOT NULL,
  -- The extra amount the decision was made for.
  "extraAmount" DECIMAL(12,2) NOT NULL,
  "remark" VARCHAR(500) NOT NULL,
  "decidedById" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Set when the Admin decided again before Accounts completed it.
  "replacedAt" TIMESTAMP(3),
  -- What Accounts recorded. The money that was refunded or kept.
  "amount" DECIMAL(12,2),
  "paidOn" DATE,
  "utr" VARCHAR(100),
  "fileKey" TEXT,
  "note" VARCHAR(500),
  "recordedById" TEXT,
  "recordedAt" TIMESTAMP(3),
  CONSTRAINT "StudentRefund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StudentRefund_decision_check" CHECK ("extraAmount" > 0 AND btrim("remark") <> ''),
  CONSTRAINT "StudentRefund_record_check" CHECK (CASE
    WHEN "recordedAt" IS NULL THEN num_nonnulls("amount", "paidOn", "utr", "fileKey", "note", "recordedById") = 0
    ELSE "replacedAt" IS NULL AND "recordedById" IS NOT NULL AND btrim(coalesce("note", '')) <> '' AND "amount" IS NOT NULL
      AND CASE "decision"
        -- Never more than the extra amount, and always with its date, UTR and proof.
        WHEN 'REFUND' THEN "amount" > 0 AND "amount" <= "extraAmount" AND "paidOn" IS NOT NULL
          AND btrim(coalesce("utr", '')) <> '' AND btrim(coalesce("fileKey", '')) <> ''
        ELSE "amount" = "extraAmount" AND num_nonnulls("paidOn", "utr", "fileKey") = 0
      END
    END),
  CONSTRAINT "StudentRefund_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentRefund_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentRefund_decidedById_organizationId_fkey" FOREIGN KEY ("decidedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentRefund_recordedById_organizationId_fkey" FOREIGN KEY ("recordedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StudentRefund_id_organizationId_key" ON "StudentRefund"("id", "organizationId");
CREATE INDEX "StudentRefund_organizationId_studentId_idx" ON "StudentRefund"("organizationId", "studentId");
-- One decision per student waits for Accounts at a time.
CREATE UNIQUE INDEX "StudentRefund_one_open_per_student" ON "StudentRefund"("organizationId", "studentId") WHERE "recordedAt" IS NULL AND "replacedAt" IS NULL;
-- The same bank transfer cannot be recorded as two refunds.
CREATE UNIQUE INDEX "StudentRefund_utr_unique" ON "StudentRefund"("organizationId", lower("utr")) WHERE "utr" IS NOT NULL;

ALTER TABLE "StudentRefund" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentRefund" FORCE ROW LEVEL SECURITY;
CREATE POLICY student_refund_isolation ON "StudentRefund" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

-- The app can never delete a row or change a decision. It can replace an open one or complete it.
REVOKE ALL ON TABLE "StudentRefund" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "StudentRefund" TO crm_app;
GRANT UPDATE ("replacedAt", "amount", "paidOn", "utr", "fileKey", "note", "recordedById", "recordedAt") ON TABLE "StudentRefund" TO crm_app;

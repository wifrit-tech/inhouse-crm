-- Consultancy fees, used by INTERNAL workspaces only. Adds five tables and one index, and changes no existing row.
CREATE TYPE "ConsultancyEntryType" AS ENUM ('FEE', 'PAYMENT', 'CONCESSION', 'REVERSAL');
CREATE TYPE "ConsultancyPaymentMode" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CARD');

-- One row per student, created when the total fee is first added.
-- totalFee includes the registration fee. paidTotal does not: registration money is read from "Payment".
CREATE TABLE "ConsultancyAccount" (
  "studentId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "totalFee" DECIMAL(12,2) NOT NULL,
  "paidTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "concessionTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ConsultancyAccount_pkey" PRIMARY KEY ("studentId"),
  CONSTRAINT "ConsultancyAccount_amounts_check" CHECK (
    "totalFee" > 0 AND "paidTotal" >= 0 AND "concessionTotal" >= 0
    AND "paidTotal" + "concessionTotal" <= "totalFee"),
  CONSTRAINT "ConsultancyAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultancyAccount_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ConsultancyAccount_studentId_organizationId_key" ON "ConsultancyAccount"("studentId", "organizationId");
CREATE INDEX "ConsultancyAccount_organizationId_idx" ON "ConsultancyAccount"("organizationId");

CREATE TABLE "ConsultancyLedger" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "bankAccount" VARCHAR(120),
  "company" VARCHAR(120),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ConsultancyLedger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultancyLedger_name_check" CHECK (btrim("name") <> ''),
  CONSTRAINT "ConsultancyLedger_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ConsultancyLedger_id_organizationId_key" ON "ConsultancyLedger"("id", "organizationId");
-- One ledger name may have several bank accounts, but the same pair cannot be added twice.
CREATE UNIQUE INDEX "ConsultancyLedger_name_account_unique"
  ON "ConsultancyLedger" ("organizationId", lower(btrim("name")), lower(btrim(coalesce("bankAccount", ''))));

-- Statement lines. The app can add rows but never delete them, and can only change "reversedAt".
-- "amount" is what the line is worth. The statement shows payments in Dr and their reversals in Cr.
CREATE TABLE "ConsultancyEntry" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "type" "ConsultancyEntryType" NOT NULL,
  "entryDate" DATE NOT NULL,
  "particulars" VARCHAR(120) NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "narration" VARCHAR(500),
  "receiptNumber" INTEGER,
  "mode" "ConsultancyPaymentMode",
  "ledgerId" TEXT,
  "utr" VARCHAR(100),
  "fileKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "reversesEntryId" TEXT,
  -- Set on the original line when it is reversed. This frees its UTR.
  "reversedAt" TIMESTAMP(3),
  -- The form's one-time ID, so a repeated submission is not saved twice.
  "requestId" VARCHAR(64) NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultancyEntry_pkey" PRIMARY KEY ("id"),
  -- Only a fee change may be negative, when the total fee is lowered.
  CONSTRAINT "ConsultancyEntry_amount_check" CHECK ("amount" > 0 OR ("type" = 'FEE' AND "amount" < 0)),
  CONSTRAINT "ConsultancyEntry_files_check" CHECK (cardinality("fileKeys") <= 5),
  CONSTRAINT "ConsultancyEntry_reversed_check" CHECK ("reversedAt" IS NULL OR "type" IN ('PAYMENT', 'CONCESSION')),
  CONSTRAINT "ConsultancyEntry_payment_check" CHECK (
    CASE WHEN "type" = 'PAYMENT'
      THEN "receiptNumber" IS NOT NULL AND "receiptNumber" > 0 AND "mode" IS NOT NULL AND "ledgerId" IS NOT NULL
        AND ("mode" = 'CASH' OR btrim(coalesce("utr", '')) <> '')
      ELSE "receiptNumber" IS NULL AND "mode" IS NULL AND "ledgerId" IS NULL AND "utr" IS NULL AND cardinality("fileKeys") = 0
    END),
  CONSTRAINT "ConsultancyEntry_reversal_check" CHECK (
    CASE WHEN "type" = 'REVERSAL'
      THEN "reversesEntryId" IS NOT NULL AND btrim(coalesce("narration", '')) <> ''
      ELSE "reversesEntryId" IS NULL
    END),
  CONSTRAINT "ConsultancyEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultancyEntry_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "ConsultancyAccount"("studentId", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultancyEntry_ledgerId_organizationId_fkey" FOREIGN KEY ("ledgerId", "organizationId") REFERENCES "ConsultancyLedger"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultancyEntry_createdById_organizationId_fkey" FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ConsultancyEntry_id_studentId_organizationId_key" ON "ConsultancyEntry"("id", "studentId", "organizationId");
-- An entry can be reversed only once, and only for the same student.
CREATE UNIQUE INDEX "ConsultancyEntry_reversesEntryId_studentId_organizationId_key" ON "ConsultancyEntry"("reversesEntryId", "studentId", "organizationId");
ALTER TABLE "ConsultancyEntry" ADD CONSTRAINT "ConsultancyEntry_reversesEntryId_studentId_organizationId_fkey"
  FOREIGN KEY ("reversesEntryId", "studentId", "organizationId") REFERENCES "ConsultancyEntry"("id", "studentId", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ConsultancyEntry_organizationId_receiptNumber_key" ON "ConsultancyEntry"("organizationId", "receiptNumber");
CREATE UNIQUE INDEX "ConsultancyEntry_organizationId_requestId_type_key" ON "ConsultancyEntry"("organizationId", "requestId", "type");
CREATE INDEX "ConsultancyEntry_organizationId_studentId_entryDate_idx" ON "ConsultancyEntry"("organizationId", "studentId", "entryDate");
CREATE INDEX "ConsultancyEntry_organizationId_ledgerId_idx" ON "ConsultancyEntry"("organizationId", "ledgerId");
-- Two payments cannot hold the same UTR, even when sent at the same moment. A reversed payment gives its UTR back.
CREATE UNIQUE INDEX "ConsultancyEntry_active_utr_unique"
  ON "ConsultancyEntry" ("organizationId", lower(btrim("utr")))
  WHERE "type" = 'PAYMENT' AND "reversedAt" IS NULL AND "utr" IS NOT NULL AND btrim("utr") <> '';

CREATE TABLE "ConsultancyRemark" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "remark" VARCHAR(1000) NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultancyRemark_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsultancyRemark_remark_check" CHECK (btrim("remark") <> ''),
  CONSTRAINT "ConsultancyRemark_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultancyRemark_studentId_organizationId_fkey" FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ConsultancyRemark_createdById_organizationId_fkey" FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ConsultancyRemark_organizationId_studentId_createdAt_idx" ON "ConsultancyRemark"("organizationId", "studentId", "createdAt");

CREATE TABLE "ConsultancyReceiptCounter" (
  "organizationId" TEXT NOT NULL,
  "nextReceiptNumber" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsultancyReceiptCounter_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "ConsultancyReceiptCounter_positive_check" CHECK ("nextReceiptNumber" > 0),
  CONSTRAINT "ConsultancyReceiptCounter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Keeps the student lists fast when sorted or filtered by registration date.
CREATE INDEX "Student_organizationId_createdAt_idx" ON "Student"("organizationId", "createdAt");

-- Tenant isolation
ALTER TABLE "ConsultancyAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConsultancyAccount" FORCE ROW LEVEL SECURITY;
CREATE POLICY consultancy_account_isolation ON "ConsultancyAccount" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "ConsultancyLedger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConsultancyLedger" FORCE ROW LEVEL SECURITY;
CREATE POLICY consultancy_ledger_isolation ON "ConsultancyLedger" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "ConsultancyEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConsultancyEntry" FORCE ROW LEVEL SECURITY;
CREATE POLICY consultancy_entry_isolation ON "ConsultancyEntry" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "ConsultancyRemark" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConsultancyRemark" FORCE ROW LEVEL SECURITY;
CREATE POLICY consultancy_remark_isolation ON "ConsultancyRemark" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "ConsultancyReceiptCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConsultancyReceiptCounter" FORCE ROW LEVEL SECURITY;
CREATE POLICY consultancy_receipt_counter_isolation ON "ConsultancyReceiptCounter" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

REVOKE ALL ON TABLE "ConsultancyAccount", "ConsultancyLedger", "ConsultancyEntry", "ConsultancyRemark", "ConsultancyReceiptCounter" FROM crm_app;
GRANT SELECT, INSERT, UPDATE ON TABLE "ConsultancyAccount", "ConsultancyLedger", "ConsultancyReceiptCounter" TO crm_app;
GRANT SELECT, INSERT ON TABLE "ConsultancyEntry", "ConsultancyRemark" TO crm_app;
GRANT UPDATE ("reversedAt") ON TABLE "ConsultancyEntry" TO crm_app;

-- Only the Organization Admin of INTERNAL workspaces gets the new permissions.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
    SELECT gen_random_uuid()::text, o."id", 'CRM_ORGANIZATION_ADMIN', p.permission, 'ALL'
    FROM "Organization" o
    CROSS JOIN (VALUES
      ('consultancy:students'), ('consultancy:edit-fee'), ('consultancy:remarks'),
      ('consultancy:receivables'), ('consultancy:collect'), ('consultancy:concession'),
      ('consultancy:statement'), ('consultancy:reverse'), ('consultancy:cancelled'),
      ('consultancy:export'), ('consultancy:manage-ledgers')
    ) AS p(permission)
    WHERE o."id" = org_id AND o."workspaceType" = 'INTERNAL'
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
  END LOOP;
END $$;

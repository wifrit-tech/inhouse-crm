-- What each consultancy payment records by its mode, and cheques that count only once they are cleared.
-- Adds empty columns. Payments saved earlier keep their data and stay valid: they have no "receivedBy".
CREATE TYPE "ConsultancyChequeStatus" AS ENUM ('PENDING', 'CLEARED', 'BOUNCED');

ALTER TABLE "ConsultancyEntry"
  ADD COLUMN "paidAt" TIMESTAMP(3),
  ADD COLUMN "receivedBy" VARCHAR(120),
  ADD COLUMN "senderName" VARCHAR(120),
  ADD COLUMN "cardType" VARCHAR(10),
  -- Never the full card number and never the CVV.
  ADD COLUMN "cardLast4" VARCHAR(4),
  ADD COLUMN "approvalNumber" VARCHAR(12),
  ADD COLUMN "chequeNumber" VARCHAR(12),
  ADD COLUMN "chequeDate" DATE,
  ADD COLUMN "chequeBank" VARCHAR(120),
  ADD COLUMN "chequeStatus" "ConsultancyChequeStatus",
  ADD COLUMN "chequeStatusAt" TIMESTAMP(3),
  ADD COLUMN "chequeStatusById" TEXT;

ALTER TABLE "ConsultancyEntry" ADD CONSTRAINT "ConsultancyEntry_chequeStatusById_organizationId_fkey"
  FOREIGN KEY ("chequeStatusById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Entries with "receivedBy" must have every detail of their mode. num_nonnulls() keeps details of one mode out of another.
ALTER TABLE "ConsultancyEntry" DROP CONSTRAINT "ConsultancyEntry_payment_check";
ALTER TABLE "ConsultancyEntry" ADD CONSTRAINT "ConsultancyEntry_payment_check" CHECK (
  CASE
    WHEN "type" <> 'PAYMENT' THEN
      num_nonnulls("receiptNumber", "mode", "ledgerId", "utr", "paidAt", "receivedBy", "senderName", "cardType", "cardLast4", "approvalNumber",
        "chequeNumber", "chequeDate", "chequeBank", "chequeStatus", "chequeStatusAt", "chequeStatusById") = 0 AND cardinality("fileKeys") = 0
    WHEN "receiptNumber" IS NULL OR "receiptNumber" <= 0 OR "mode" IS NULL OR "ledgerId" IS NULL THEN false
    WHEN "receivedBy" IS NULL THEN
      ("mode" = 'CASH' OR btrim(coalesce("utr", '')) <> '')
      AND num_nonnulls("paidAt", "senderName", "cardType", "cardLast4", "approvalNumber",
        "chequeNumber", "chequeDate", "chequeBank", "chequeStatus", "chequeStatusAt", "chequeStatusById") = 0
    ELSE
      btrim("receivedBy") <> '' AND "paidAt" IS NOT NULL AND btrim(coalesce("narration", '')) <> ''
      AND ("mode" IN ('UPI', 'BANK_TRANSFER')) = (btrim(coalesce("utr", '')) <> '')
      AND ("mode" = 'BANK_TRANSFER') = (btrim(coalesce("senderName", '')) <> '')
      AND num_nonnulls("cardType", "cardLast4", "approvalNumber") = CASE WHEN "mode" = 'CARD' THEN 3 ELSE 0 END
      AND num_nonnulls("chequeNumber", "chequeDate", "chequeBank", "chequeStatus") = CASE WHEN "mode" = 'CHEQUE' THEN 4 ELSE 0 END
      -- Who cleared or bounced the cheque, and when.
      AND num_nonnulls("chequeStatusAt", "chequeStatusById") = CASE WHEN "chequeStatus" IN ('CLEARED', 'BOUNCED') THEN 2 ELSE 0 END
      AND ("mode" = 'CASH' OR cardinality("fileKeys") > 0)
  END);
ALTER TABLE "ConsultancyEntry" ADD CONSTRAINT "ConsultancyEntry_details_check" CHECK (
  ("cardType" IS NULL OR "cardType" IN ('CREDIT', 'DEBIT', 'OTHER'))
  AND ("cardLast4" IS NULL OR "cardLast4" ~ '^[0-9]{4}$')
  AND ("approvalNumber" IS NULL OR "approvalNumber" ~ '^[A-Za-z0-9]{1,12}$')
  AND ("chequeNumber" IS NULL OR "chequeNumber" ~ '^[0-9]{4,12}$')
  AND ("chequeBank" IS NULL OR btrim("chequeBank") <> ''));

-- The same cheque or card payment cannot be saved twice. A reversed payment or a bounced cheque gives its number back.
CREATE UNIQUE INDEX "ConsultancyEntry_active_cheque_unique"
  ON "ConsultancyEntry" ("organizationId", "chequeNumber", lower(regexp_replace("chequeBank", '[^[:alnum:]]', '', 'g')))
  WHERE "chequeNumber" IS NOT NULL AND "reversedAt" IS NULL AND "chequeStatus" <> 'BOUNCED';
CREATE UNIQUE INDEX "ConsultancyEntry_active_card_unique"
  ON "ConsultancyEntry" ("organizationId", lower("approvalNumber"), "cardLast4")
  WHERE "approvalNumber" IS NOT NULL AND "reversedAt" IS NULL;

-- A saved entry still cannot be edited, except for the status of its cheque and its reversal.
GRANT UPDATE ("chequeStatus", "chequeStatusAt", "chequeStatusById") ON TABLE "ConsultancyEntry" TO crm_app;

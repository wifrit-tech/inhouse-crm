CREATE UNIQUE INDEX "Payment_verified_registration_utr_unique"
ON "Payment" ("organizationId", lower(btrim("utr")))
WHERE "stage" = 'REGISTRATION' AND "status" = 'VERIFIED' AND "utr" IS NOT NULL AND btrim("utr") <> '';

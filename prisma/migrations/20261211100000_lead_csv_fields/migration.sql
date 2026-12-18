ALTER TABLE "Lead" ALTER COLUMN "name" SET DEFAULT '';
ALTER TABLE "Lead" ADD COLUMN "parentName" TEXT,
  ADD COLUMN "dateOfBirth" TIMESTAMP(3),
  ADD COLUMN "gender" TEXT,
  ADD COLUMN "neetScore" DOUBLE PRECISION,
  ADD COLUMN "hsScore" DOUBLE PRECISION,
  ADD COLUMN "hsPassYear" INTEGER,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "enquiryDate" TIMESTAMP(3);
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_csv_source_fkey"
  FOREIGN KEY ("sourceId", "organizationId") REFERENCES "LeadSource"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

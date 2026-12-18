ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "phone" TEXT;
ALTER TABLE "College" ADD COLUMN IF NOT EXISTS "countryId" TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'College_countryId_fkey') THEN
    ALTER TABLE "College" ADD CONSTRAINT "College_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "College_countryId_idx" ON "College"("countryId");
ALTER TABLE "LookupValue" ADD COLUMN IF NOT EXISTS "isRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS "firstName" TEXT, ADD COLUMN IF NOT EXISTS "middleName" TEXT, ADD COLUMN IF NOT EXISTS "lastName" TEXT, ADD COLUMN IF NOT EXISTS "photoFileKey" TEXT, ADD COLUMN IF NOT EXISTS "fatherName" TEXT, ADD COLUMN IF NOT EXISTS "fatherMobile" TEXT, ADD COLUMN IF NOT EXISTS "motherName" TEXT, ADD COLUMN IF NOT EXISTS "motherMobile" TEXT, ADD COLUMN IF NOT EXISTS "district" TEXT, ADD COLUMN IF NOT EXISTS "pinCode" TEXT, ADD COLUMN IF NOT EXISTS "hsPassYear" INTEGER, ADD COLUMN IF NOT EXISTS "hsMarks" DECIMAL(6,2), ADD COLUMN IF NOT EXISTS "neetScore" INTEGER, ADD COLUMN IF NOT EXISTS "declarationAcceptedAt" TIMESTAMP(3);
ALTER TABLE "StudentDocument" ADD COLUMN IF NOT EXISTS "rejectReason" TEXT;
DO $$
DECLARE org record;
BEGIN
  FOR org IN SELECT id FROM "Organization" WHERE "workspaceType" = 'INTERNAL' LOOP
    PERFORM set_config('app.organization_id', org.id, true);
    INSERT INTO "LookupValue" ("id","organizationId","category","code","label","sortOrder","isActive","systemKey","isRequired","createdAt","updatedAt")
    SELECT 'sdt_' || substr(md5(org.id || ':' || d.code),1,24), org.id, 'student_document_type', d.code, d.label, d.sort_order, true, d.code, d.required, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM (VALUES ('TEN_MARKSHEET','10th Marksheet',1,true),('TWELFTH_MARKSHEET','12th Marksheet',2,false),('AADHAAR_FRONT','Aadhaar Front',3,true),('AADHAAR_BACK','Aadhaar Back',4,true),('PASSPORT_FRONT','Passport Front',5,false),('PASSPORT_BACK','Passport Back',6,false),('NEET_SCORE_CARD','NEET Score Card',7,false),('PASSPORT_SIZE_PHOTO','Passport Size Photo',8,false),('TWELFTH_MARKSHEET_SECOND','12th Marksheet (2nd)',9,false),('AGREEMENT_LETTER','Agreement Letter',10,false),('HIV_REPORT','HIV Report',11,false),('PHOTO_FOR_PASSPORT','Photo for Passport',12,false),('ADMISSION_LETTER','1st Choice Admission Letter',13,false)) AS d(code,label,sort_order,required)
    ON CONFLICT ("organizationId","category","code") DO NOTHING;
    INSERT INTO "LookupValue" ("id","organizationId","category","code","label","sortOrder","isActive","systemKey","isRequired","createdAt","updatedAt")
    SELECT 'sds_' || substr(md5(org.id || ':' || d.code),1,24), org.id, 'student_document_status', d.code, d.label, d.sort_order, true, d.code, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM (VALUES ('PENDING','Pending',1),('VERIFIED','Verified',2),('REJECTED','Rejected',3)) AS d(code,label,sort_order)
    ON CONFLICT ("organizationId","category","code") DO NOTHING;
  END LOOP;
END $$;
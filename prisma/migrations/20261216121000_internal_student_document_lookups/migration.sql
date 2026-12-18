DO $$
DECLARE org_id text; org_type text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    SELECT "workspaceType" INTO org_type FROM "Organization" WHERE id = org_id;
    IF org_type = 'INTERNAL' THEN
      INSERT INTO "LookupValue" ("id","organizationId","category","code","label","sortOrder","isActive","systemKey","isRequired","createdAt","updatedAt")
      SELECT 'sdt_' || substr(md5(org_id || ':' || d.code),1,24), org_id, 'student_document_type', d.code, d.label, d.sort_order, true, d.code, d.required, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM (VALUES ('TEN_MARKSHEET','10th Marksheet',1,true),('TWELFTH_MARKSHEET','12th Marksheet',2,false),('AADHAAR_FRONT','Aadhaar Front',3,true),('AADHAAR_BACK','Aadhaar Back',4,true),('PASSPORT_FRONT','Passport Front',5,false),('PASSPORT_BACK','Passport Back',6,false),('NEET_SCORE_CARD','NEET Score Card',7,false),('PASSPORT_SIZE_PHOTO','Passport Size Photo',8,false),('TWELFTH_MARKSHEET_SECOND','12th Marksheet (2nd)',9,false),('AGREEMENT_LETTER','Agreement Letter',10,false),('HIV_REPORT','HIV Report',11,false),('PHOTO_FOR_PASSPORT','Photo for Passport',12,false),('ADMISSION_LETTER','1st Choice Admission Letter',13,false)) AS d(code,label,sort_order,required)
      ON CONFLICT ("organizationId","category","code") DO NOTHING;
      INSERT INTO "LookupValue" ("id","organizationId","category","code","label","sortOrder","isActive","systemKey","isRequired","createdAt","updatedAt")
      SELECT 'sds_' || substr(md5(org_id || ':' || d.code),1,24), org_id, 'student_document_status', d.code, d.label, d.sort_order, true, d.code, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM (VALUES ('PENDING','Pending',1),('VERIFIED','Verified',2),('REJECTED','Rejected',3)) AS d(code,label,sort_order)
      ON CONFLICT ("organizationId","category","code") DO NOTHING;
    END IF;
  END LOOP;
END $$;
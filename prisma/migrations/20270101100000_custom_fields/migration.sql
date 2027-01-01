-- Extra fields an administrator can add to the Lead, Application and Cons Fee Payment forms of an INTERNAL workspace.
-- Adds two empty tables. No existing table, column, index or row changes. rollback.sql in this folder undoes it.
CREATE TYPE "CustomFieldForm" AS ENUM ('LEAD', 'APPLICATION', 'CONSULTANCY_PAYMENT');
CREATE TYPE "CustomFieldType" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'DROPDOWN', 'CHECKBOX');

CREATE TABLE "CustomField" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "form" "CustomFieldForm" NOT NULL,
  "type" "CustomFieldType" NOT NULL,
  "label" VARCHAR(100) NOT NULL,
  -- The name without capitals, spaces and signs. Hidden fields keep theirs, so a name is never used twice.
  "nameKey" VARCHAR(100) NOT NULL,
  "hint" VARCHAR(200),
  "isRequired" BOOLEAN NOT NULL DEFAULT false,
  -- Only for DROPDOWN: [{"id", "label", "isActive"}] in the order of the list.
  "options" JSONB,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  -- Set when a field with saved values was deleted. It can be restored.
  "hiddenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomField_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomField_name_check" CHECK (btrim("label") <> '' AND btrim("nameKey") <> ''),
  CONSTRAINT "CustomField_options_check" CHECK (("type" = 'DROPDOWN') = ("options" IS NOT NULL)),
  CONSTRAINT "CustomField_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CustomField_id_organizationId_key" ON "CustomField"("id", "organizationId");
CREATE UNIQUE INDEX "CustomField_organizationId_form_nameKey_key" ON "CustomField"("organizationId", "form", "nameKey");

CREATE TABLE "CustomFieldValue" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "fieldId" TEXT NOT NULL,
  -- The record the value belongs to: exactly one of these three.
  "leadId" TEXT,
  "applicationId" TEXT,
  "entryId" TEXT,
  -- Only with entryId, because a fee entry is identified together with its student.
  "studentId" TEXT,
  -- Never empty: clearing a field removes its row.
  "value" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomFieldValue_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomFieldValue_record_check" CHECK (num_nonnulls("leadId", "applicationId", "entryId") = 1 AND ("entryId" IS NULL) = ("studentId" IS NULL)),
  CONSTRAINT "CustomFieldValue_value_check" CHECK (btrim("value") <> ''),
  CONSTRAINT "CustomFieldValue_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomFieldValue_fieldId_organizationId_fkey" FOREIGN KEY ("fieldId", "organizationId") REFERENCES "CustomField"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomFieldValue_leadId_organizationId_fkey" FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomFieldValue_applicationId_organizationId_fkey" FOREIGN KEY ("applicationId", "organizationId") REFERENCES "CollegeApplication"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomFieldValue_entryId_studentId_organizationId_fkey" FOREIGN KEY ("entryId", "studentId", "organizationId") REFERENCES "ConsultancyEntry"("id", "studentId", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- One value per field and record. They also find all values of a record.
CREATE UNIQUE INDEX "CustomFieldValue_leadId_fieldId_key" ON "CustomFieldValue"("leadId", "fieldId");
CREATE UNIQUE INDEX "CustomFieldValue_applicationId_fieldId_key" ON "CustomFieldValue"("applicationId", "fieldId");
CREATE UNIQUE INDEX "CustomFieldValue_entryId_fieldId_key" ON "CustomFieldValue"("entryId", "fieldId");
CREATE INDEX "CustomFieldValue_organizationId_fieldId_idx" ON "CustomFieldValue"("organizationId", "fieldId");

ALTER TABLE "CustomField" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomField" FORCE ROW LEVEL SECURITY;
CREATE POLICY custom_field_isolation ON "CustomField" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "CustomFieldValue" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomFieldValue" FORCE ROW LEVEL SECURITY;
CREATE POLICY custom_field_value_isolation ON "CustomFieldValue" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

-- The app can never turn a field into another type or form, or move a value to another record.
REVOKE ALL ON TABLE "CustomField", "CustomFieldValue" FROM crm_app;
GRANT SELECT, INSERT, DELETE ON TABLE "CustomField", "CustomFieldValue" TO crm_app;
GRANT UPDATE ("label", "nameKey", "hint", "isRequired", "options", "sortOrder", "hiddenAt", "updatedAt") ON TABLE "CustomField" TO crm_app;
GRANT UPDATE ("value", "updatedAt") ON TABLE "CustomFieldValue" TO crm_app;

-- Names, help texts and hiding of the CRM's own fields on the Lead, Application and Cons Fee Payment forms of an INTERNAL workspace.
-- Adds one empty table. No existing table, column, index or row changes. While it is empty, every form is as before.
-- rollback.sql in this folder undoes it. Needs 20270101100000_custom_fields.
CREATE TABLE "BuiltInFieldSetting" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "form" "CustomFieldForm" NOT NULL,
  -- The key in BUILT_IN_FIELDS (packages/shared/src/custom-fields.ts).
  "fieldKey" VARCHAR(40) NOT NULL,
  -- Empty means the original name.
  "label" VARCHAR(100),
  -- The name without capitals, spaces and signs, so two fields of a form never get the same one.
  "nameKey" VARCHAR(100),
  "hint" VARCHAR(200),
  -- Set while the field is hidden from the form. The saved values stay in their own columns.
  "hiddenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BuiltInFieldSetting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BuiltInFieldSetting_name_check" CHECK (("label" IS NULL) = ("nameKey" IS NULL) AND btrim("label") <> '' AND btrim("nameKey") <> ''),
  CONSTRAINT "BuiltInFieldSetting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BuiltInFieldSetting_organizationId_form_fieldKey_key" ON "BuiltInFieldSetting"("organizationId", "form", "fieldKey");
CREATE UNIQUE INDEX "BuiltInFieldSetting_organizationId_form_nameKey_key" ON "BuiltInFieldSetting"("organizationId", "form", "nameKey");

ALTER TABLE "BuiltInFieldSetting" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BuiltInFieldSetting" FORCE ROW LEVEL SECURITY;
CREATE POLICY built_in_field_setting_isolation ON "BuiltInFieldSetting" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

-- The app can never move a setting to another field or form.
REVOKE ALL ON TABLE "BuiltInFieldSetting" FROM crm_app;
GRANT SELECT, INSERT, DELETE ON TABLE "BuiltInFieldSetting" TO crm_app;
GRANT UPDATE ("label", "nameKey", "hint", "hiddenAt", "updatedAt") ON TABLE "BuiltInFieldSetting" TO crm_app;

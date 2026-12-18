-- LookupValue is confirmed empty in the backed-up database. Preserve its
-- existing constraints and indexes while changing only the category type.
ALTER TABLE "LookupValue"
  ALTER COLUMN "category" TYPE TEXT USING "category"::text;

DROP TYPE "LookupCategory";

CREATE TABLE "FieldBinding" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "fieldKey" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FieldBinding_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FieldBinding_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FieldBinding_organizationId_fieldKey_key"
  ON "FieldBinding"("organizationId", "fieldKey");
CREATE INDEX "FieldBinding_organizationId_category_idx"
  ON "FieldBinding"("organizationId", "category");

ALTER TABLE "FieldBinding" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FieldBinding" FORCE ROW LEVEL SECURITY;
CREATE POLICY field_binding_organization_isolation ON "FieldBinding"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "FieldBinding" TO crm_app;

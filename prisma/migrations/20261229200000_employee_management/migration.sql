-- Employee Management, used by INTERNAL workspaces only. No row is deleted.
ALTER TABLE "User"
  ADD COLUMN "employeeNumber" INTEGER,
  ADD COLUMN "designation" VARCHAR(120),
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD CONSTRAINT "User_employeeNumber_check" CHECK ("employeeNumber" > 0);
CREATE UNIQUE INDEX "User_organizationId_employeeNumber_key" ON "User"("organizationId", "employeeNumber");

-- The next employee ID. It only goes up, so an ID is never reused.
CREATE TABLE "OrganizationEmployeeNumberCounter" (
  "organizationId" TEXT NOT NULL,
  "nextEmployeeNumber" INTEGER NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrganizationEmployeeNumberCounter_pkey" PRIMARY KEY ("organizationId"),
  CONSTRAINT "OrganizationEmployeeNumberCounter_positive_check" CHECK ("nextEmployeeNumber" > 0),
  CONSTRAINT "OrganizationEmployeeNumberCounter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Encrypted copy of an employee's password. Sign-in still uses only the hash in "User".
CREATE TABLE "EmployeePassword" (
  "userId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "passwordCipher" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmployeePassword_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "EmployeePassword_userId_organizationId_fkey" FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EmployeePassword_userId_organizationId_key" ON "EmployeePassword"("userId", "organizationId");

ALTER TABLE "OrganizationEmployeeNumberCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrganizationEmployeeNumberCounter" FORCE ROW LEVEL SECURITY;
CREATE POLICY organization_employee_number_counter_isolation ON "OrganizationEmployeeNumberCounter" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
REVOKE DELETE ON TABLE "OrganizationEmployeeNumberCounter" FROM crm_app;
GRANT SELECT, INSERT, UPDATE ON TABLE "OrganizationEmployeeNumberCounter" TO crm_app;

ALTER TABLE "EmployeePassword" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmployeePassword" FORCE ROW LEVEL SECURITY;
CREATE POLICY employee_password_isolation ON "EmployeePassword" FOR ALL
  USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "EmployeePassword" TO crm_app;

-- Number existing INTERNAL staff from 1, oldest account first. New employees start at 370.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM "Organization" WHERE "id" = org_id AND "workspaceType" = 'INTERNAL');

    UPDATE "User" u SET "employeeNumber" = staff.employee_number
    FROM (
      SELECT s."id", (ROW_NUMBER() OVER (ORDER BY s."createdAt", s."id"))::int AS employee_number
      FROM "User" s
      WHERE s."organizationId" = org_id AND s."role" <> 'STUDENT'
        AND NOT EXISTS (SELECT 1 FROM "Student" st WHERE st."organizationId" = org_id AND st."userId" = s."id")
    ) staff
    WHERE u."id" = staff."id" AND u."organizationId" = org_id;

    INSERT INTO "OrganizationEmployeeNumberCounter" ("organizationId", "nextEmployeeNumber")
    SELECT org_id, GREATEST(370, COALESCE(MAX("employeeNumber"), 0) + 1) FROM "User" WHERE "organizationId" = org_id;
  END LOOP;
END $$;

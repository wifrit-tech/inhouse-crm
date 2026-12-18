CREATE TABLE "College" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "city" TEXT NOT NULL,
  "country" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "College_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "College_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "College_id_organizationId_key"
  ON "College"("id", "organizationId");
CREATE UNIQUE INDEX "College_organizationId_name_key"
  ON "College"("organizationId", "name");
CREATE INDEX "College_organizationId_isActive_idx"
  ON "College"("organizationId", "isActive");

CREATE TABLE "EmployeeCollegeAccess" (
  "organizationId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "collegeId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmployeeCollegeAccess_pkey"
    PRIMARY KEY ("organizationId", "employeeId", "collegeId"),
  CONSTRAINT "EmployeeCollegeAccess_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeCollegeAccess_employeeId_organizationId_fkey"
    FOREIGN KEY ("employeeId", "organizationId")
    REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeCollegeAccess_collegeId_organizationId_fkey"
    FOREIGN KEY ("collegeId", "organizationId")
    REFERENCES "College"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "EmployeeCollegeAccess_organizationId_collegeId_idx"
  ON "EmployeeCollegeAccess"("organizationId", "collegeId");

ALTER TABLE "College" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "College" FORCE ROW LEVEL SECURITY;
CREATE POLICY college_organization_isolation ON "College"
  FOR ALL
  USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());

ALTER TABLE "EmployeeCollegeAccess" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmployeeCollegeAccess" FORCE ROW LEVEL SECURITY;
CREATE POLICY employee_college_access_organization_isolation
  ON "EmployeeCollegeAccess"
  FOR ALL
  USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());

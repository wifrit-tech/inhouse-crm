CREATE TABLE "EmployeeCollegeAccessHistory" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "collegeId" TEXT NOT NULL,
  "changedById" TEXT,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmployeeCollegeAccessHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EmployeeCollegeAccessHistory_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeCollegeAccessHistory_employeeId_organizationId_fkey"
    FOREIGN KEY ("employeeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeCollegeAccessHistory_collegeId_organizationId_fkey"
    FOREIGN KEY ("collegeId", "organizationId") REFERENCES "College"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EmployeeCollegeAccessHistory_changedById_organizationId_fkey"
    FOREIGN KEY ("changedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EmployeeCollegeAccessHistory_id_organizationId_key"
  ON "EmployeeCollegeAccessHistory"("id", "organizationId");
CREATE INDEX "EmployeeCollegeAccessHistory_organizationId_collegeId_createdAt_idx"
  ON "EmployeeCollegeAccessHistory"("organizationId", "collegeId", "createdAt");
CREATE INDEX "EmployeeCollegeAccessHistory_organizationId_employeeId_createdAt_idx"
  ON "EmployeeCollegeAccessHistory"("organizationId", "employeeId", "createdAt");

INSERT INTO "EmployeeCollegeAccessHistory"
  ("id", "organizationId", "employeeId", "collegeId", "action", "createdAt")
SELECT 'legacy_' || md5("organizationId" || ':' || "employeeId" || ':' || "collegeId"),
       "organizationId", "employeeId", "collegeId", 'EXISTING_ASSIGNMENT', "createdAt"
FROM "EmployeeCollegeAccess";

CREATE TABLE "CollegeApplicationHistory" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "changedById" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "previousValue" TEXT,
  "newValue" TEXT,
  "studentMessage" TEXT,
  "internalRemarks" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CollegeApplicationHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CollegeApplicationHistory_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplicationHistory_applicationId_organizationId_fkey"
    FOREIGN KEY ("applicationId", "organizationId") REFERENCES "CollegeApplication"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplicationHistory_changedById_organizationId_fkey"
    FOREIGN KEY ("changedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CollegeApplicationHistory_id_organizationId_key"
  ON "CollegeApplicationHistory"("id", "organizationId");
CREATE INDEX "CollegeApplicationHistory_organizationId_applicationId_createdAt_idx"
  ON "CollegeApplicationHistory"("organizationId", "applicationId", "createdAt");
CREATE INDEX "CollegeApplicationHistory_organizationId_eventType_createdAt_idx"
  ON "CollegeApplicationHistory"("organizationId", "eventType", "createdAt");

CREATE TABLE "CollegeApplicationAssignmentHistory" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "previousAssigneeId" TEXT,
  "newAssigneeId" TEXT,
  "changedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CollegeApplicationAssignmentHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CollegeApplicationAssignmentHistory_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplicationAssignmentHistory_applicationId_organizationId_fkey"
    FOREIGN KEY ("applicationId", "organizationId") REFERENCES "CollegeApplication"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplicationAssignmentHistory_previousAssigneeId_organizationId_fkey"
    FOREIGN KEY ("previousAssigneeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplicationAssignmentHistory_newAssigneeId_organizationId_fkey"
    FOREIGN KEY ("newAssigneeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollegeApplicationAssignmentHistory_changedById_organizationId_fkey"
    FOREIGN KEY ("changedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CollegeApplicationAssignmentHistory_id_organizationId_key"
  ON "CollegeApplicationAssignmentHistory"("id", "organizationId");
CREATE INDEX "CollegeApplicationAssignmentHistory_organizationId_applicationId_createdAt_idx"
  ON "CollegeApplicationAssignmentHistory"("organizationId", "applicationId", "createdAt");
CREATE INDEX "CollegeApplicationAssignmentHistory_organizationId_newAssigneeId_createdAt_idx"
  ON "CollegeApplicationAssignmentHistory"("organizationId", "newAssigneeId", "createdAt");

INSERT INTO "CollegeApplicationAssignmentHistory"
  ("id", "organizationId", "applicationId", "newAssigneeId", "createdAt")
SELECT 'legacy_' || md5("organizationId" || ':' || "id" || ':' || "assignedToId"),
       "organizationId", "id", "assignedToId", "updatedAt"
FROM "CollegeApplication"
WHERE "assignedToId" IS NOT NULL;

ALTER TABLE "EmployeeCollegeAccessHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmployeeCollegeAccessHistory" FORCE ROW LEVEL SECURITY;
CREATE POLICY employee_college_access_history_isolation ON "EmployeeCollegeAccessHistory"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
REVOKE UPDATE, DELETE ON TABLE "EmployeeCollegeAccessHistory" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "EmployeeCollegeAccessHistory" TO crm_app;

ALTER TABLE "CollegeApplicationHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CollegeApplicationHistory" FORCE ROW LEVEL SECURITY;
CREATE POLICY college_application_history_isolation ON "CollegeApplicationHistory"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
REVOKE UPDATE, DELETE ON TABLE "CollegeApplicationHistory" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "CollegeApplicationHistory" TO crm_app;

ALTER TABLE "CollegeApplicationAssignmentHistory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CollegeApplicationAssignmentHistory" FORCE ROW LEVEL SECURITY;
CREATE POLICY college_application_assignment_history_isolation ON "CollegeApplicationAssignmentHistory"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
REVOKE UPDATE, DELETE ON TABLE "CollegeApplicationAssignmentHistory" FROM crm_app;
GRANT SELECT, INSERT ON TABLE "CollegeApplicationAssignmentHistory" TO crm_app;

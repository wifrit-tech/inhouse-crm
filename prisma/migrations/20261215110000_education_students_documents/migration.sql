CREATE TYPE "DocumentKind" AS ENUM ('UPLOAD', 'SCAN', 'TRANSLATION');

CREATE TABLE "Student" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "leadId" TEXT,
  "userId" TEXT,
  "branchId" TEXT NOT NULL,
  "stateId" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "dob" DATE,
  "gender" TEXT,
  "phone" TEXT NOT NULL,
  "email" TEXT,
  "address" TEXT,
  "registrationNo" TEXT NOT NULL,
  "statusId" TEXT,
  "registrationFee" DECIMAL(12,2),
  "remainingFee" DECIMAL(12,2),
  "airline" TEXT,
  "flightNumber" TEXT,
  "fromAirport" TEXT,
  "toAirport" TEXT,
  "departureAt" TIMESTAMP(3),
  "ticketRef" TEXT,
  "ticketFileKey" TEXT,
  "ticketStatusId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Student_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Student_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Student_leadId_organizationId_fkey"
    FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Student_userId_organizationId_fkey"
    FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Student_branchId_organizationId_fkey"
    FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Student_stateId_fkey"
    FOREIGN KEY ("stateId") REFERENCES "State"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Student_statusId_organizationId_fkey"
    FOREIGN KEY ("statusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Student_ticketStatusId_organizationId_fkey"
    FOREIGN KEY ("ticketStatusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Student_id_organizationId_key" ON "Student"("id", "organizationId");
CREATE UNIQUE INDEX "Student_organizationId_leadId_key" ON "Student"("organizationId", "leadId");
CREATE UNIQUE INDEX "Student_organizationId_userId_key" ON "Student"("organizationId", "userId");
CREATE UNIQUE INDEX "Student_organizationId_registrationNo_key" ON "Student"("organizationId", "registrationNo");
CREATE INDEX "Student_organizationId_branchId_idx" ON "Student"("organizationId", "branchId");
CREATE INDEX "Student_organizationId_statusId_idx" ON "Student"("organizationId", "statusId");

CREATE TABLE "StudentDocument" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "docTypeId" TEXT,
  "kind" "DocumentKind" NOT NULL,
  "version" INTEGER NOT NULL,
  "fileKey" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "statusId" TEXT,
  "translationStatusId" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "remarks" TEXT,
  "uploadedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudentDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StudentDocument_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocument_studentId_organizationId_fkey"
    FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocument_docTypeId_organizationId_fkey"
    FOREIGN KEY ("docTypeId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocument_statusId_organizationId_fkey"
    FOREIGN KEY ("statusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocument_translationStatusId_organizationId_fkey"
    FOREIGN KEY ("translationStatusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocument_reviewedById_organizationId_fkey"
    FOREIGN KEY ("reviewedById", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StudentDocument_uploadedById_organizationId_fkey"
    FOREIGN KEY ("uploadedById", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StudentDocument_id_organizationId_key"
  ON "StudentDocument"("id", "organizationId");
CREATE UNIQUE INDEX "StudentDocument_organizationId_studentId_docTypeId_kind_version_key"
  ON "StudentDocument"("organizationId", "studentId", "docTypeId", "kind", "version");
CREATE INDEX "StudentDocument_organizationId_studentId_statusId_idx"
  ON "StudentDocument"("organizationId", "studentId", "statusId");

ALTER TABLE "Student" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Student" FORCE ROW LEVEL SECURITY;
CREATE POLICY student_organization_isolation ON "Student"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Student" TO crm_app;

ALTER TABLE "StudentDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY student_document_organization_isolation ON "StudentDocument"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentDocument" TO crm_app;

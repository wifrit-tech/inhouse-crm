CREATE TYPE "MovementType" AS ENUM ('RECEIVED', 'DISPATCHED', 'RECEIVED_MAIN', 'HANDOVER');

CREATE TABLE "Batch" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "destination" TEXT NOT NULL,
  "departureDate" TIMESTAMP(3) NOT NULL,
  "capacity" INTEGER NOT NULL,
  "statusId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Batch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Batch_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Batch_statusId_organizationId_fkey"
    FOREIGN KEY ("statusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Batch_id_organizationId_key" ON "Batch"("id", "organizationId");
CREATE UNIQUE INDEX "Batch_organizationId_name_key" ON "Batch"("organizationId", "name");
CREATE INDEX "Batch_organizationId_departureDate_statusId_idx"
  ON "Batch"("organizationId", "departureDate", "statusId");

CREATE TABLE "BatchStudent" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "statusId" TEXT,
  "cancelReason" TEXT,
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "departedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BatchStudent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BatchStudent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BatchStudent_batchId_organizationId_fkey"
    FOREIGN KEY ("batchId", "organizationId") REFERENCES "Batch"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BatchStudent_studentId_organizationId_fkey"
    FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BatchStudent_statusId_organizationId_fkey"
    FOREIGN KEY ("statusId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "BatchStudent_cancelledById_organizationId_fkey"
    FOREIGN KEY ("cancelledById", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BatchStudent_id_organizationId_key"
  ON "BatchStudent"("id", "organizationId");
CREATE UNIQUE INDEX "BatchStudent_organizationId_batchId_studentId_key"
  ON "BatchStudent"("organizationId", "batchId", "studentId");
CREATE INDEX "BatchStudent_organizationId_studentId_statusId_idx"
  ON "BatchStudent"("organizationId", "studentId", "statusId");

CREATE TABLE "DocumentMovement" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "docTypeId" TEXT,
  "movementType" "MovementType" NOT NULL,
  "fromBranchId" TEXT,
  "toBranchId" TEXT,
  "courierNo" TEXT,
  "conditionId" TEXT,
  "handedById" TEXT,
  "receivedById" TEXT,
  "batchId" TEXT,
  "remarks" TEXT,
  "movedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DocumentMovement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentMovement_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_studentId_organizationId_fkey"
    FOREIGN KEY ("studentId", "organizationId") REFERENCES "Student"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_docTypeId_organizationId_fkey"
    FOREIGN KEY ("docTypeId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_conditionId_organizationId_fkey"
    FOREIGN KEY ("conditionId", "organizationId") REFERENCES "LookupValue"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_fromBranchId_organizationId_fkey"
    FOREIGN KEY ("fromBranchId", "organizationId") REFERENCES "Branch"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_toBranchId_organizationId_fkey"
    FOREIGN KEY ("toBranchId", "organizationId") REFERENCES "Branch"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_handedById_organizationId_fkey"
    FOREIGN KEY ("handedById", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_receivedById_organizationId_fkey"
    FOREIGN KEY ("receivedById", "organizationId") REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentMovement_batchId_organizationId_fkey"
    FOREIGN KEY ("batchId", "organizationId") REFERENCES "Batch"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DocumentMovement_id_organizationId_key"
  ON "DocumentMovement"("id", "organizationId");
CREATE INDEX "DocumentMovement_organizationId_studentId_movedAt_idx"
  ON "DocumentMovement"("organizationId", "studentId", "movedAt");
CREATE INDEX "DocumentMovement_organizationId_batchId_idx"
  ON "DocumentMovement"("organizationId", "batchId");

ALTER TABLE "Batch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Batch" FORCE ROW LEVEL SECURITY;
CREATE POLICY batch_organization_isolation ON "Batch"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Batch" TO crm_app;

ALTER TABLE "BatchStudent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BatchStudent" FORCE ROW LEVEL SECURITY;
CREATE POLICY batch_student_organization_isolation ON "BatchStudent"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "BatchStudent" TO crm_app;

ALTER TABLE "DocumentMovement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DocumentMovement" FORCE ROW LEVEL SECURITY;
CREATE POLICY document_movement_organization_isolation ON "DocumentMovement"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "DocumentMovement" TO crm_app;

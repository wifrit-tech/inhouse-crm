-- Exam batches: students who sit the same written exam or interview at the same time.
CREATE TYPE "ExamBatchType" AS ENUM ('WRITTEN', 'INTERVIEW');
CREATE TYPE "ExamBatchResult" AS ENUM ('PENDING', 'PASSED', 'FAILED');

CREATE TABLE "ExamBatch" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" "ExamBatchType" NOT NULL,
  "examAt" TIMESTAMP(3) NOT NULL,
  "meetingUrl" TEXT,
  "instructions" TEXT,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExamBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ExamBatch_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ExamBatch_createdById_organizationId_fkey"
    FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ExamBatch_id_organizationId_key" ON "ExamBatch"("id", "organizationId");
CREATE INDEX "ExamBatch_organizationId_examAt_idx" ON "ExamBatch"("organizationId", "examAt");

CREATE TABLE "ExamBatchStudent" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "examBatchId" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "result" "ExamBatchResult" NOT NULL DEFAULT 'PENDING',
  "emailSentAt" TIMESTAMP(3),
  "whatsappOpenedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExamBatchStudent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ExamBatchStudent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ExamBatchStudent_examBatchId_organizationId_fkey"
    FOREIGN KEY ("examBatchId", "organizationId") REFERENCES "ExamBatch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ExamBatchStudent_applicationId_organizationId_fkey"
    FOREIGN KEY ("applicationId", "organizationId") REFERENCES "CollegeApplication"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ExamBatchStudent_id_organizationId_key" ON "ExamBatchStudent"("id", "organizationId");
CREATE UNIQUE INDEX "ExamBatchStudent_examBatchId_applicationId_key" ON "ExamBatchStudent"("examBatchId", "applicationId");
CREATE INDEX "ExamBatchStudent_organizationId_applicationId_idx" ON "ExamBatchStudent"("organizationId", "applicationId");

ALTER TABLE "ExamBatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamBatch" FORCE ROW LEVEL SECURITY;
CREATE POLICY exam_batch_organization_isolation ON "ExamBatch"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
ALTER TABLE "ExamBatchStudent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExamBatchStudent" FORCE ROW LEVEL SECURITY;
CREATE POLICY exam_batch_student_organization_isolation ON "ExamBatchStudent"
  FOR ALL USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ExamBatch", "ExamBatchStudent" TO crm_app;

ALTER TABLE "Student"
  ADD COLUMN "agentId" TEXT,
  ADD COLUMN "agentAdmissionAssigneeId" TEXT,
  ADD COLUMN "agentHandledBySnapshot" TEXT,
  ADD COLUMN "agentCountryIdSnapshot" TEXT,
  ADD COLUMN "agentCollegeIdSnapshot" TEXT,
  ADD COLUMN "agentAssignmentCancelledAt" TIMESTAMP(3),
  ADD COLUMN "agentAssignmentCancelledById" TEXT,
  ADD COLUMN "agentAssignmentCancelReason" TEXT;

ALTER TABLE "Student"
  ADD CONSTRAINT "Student_agentId_organizationId_fkey"
    FOREIGN KEY ("agentId", "organizationId")
    REFERENCES "Agent"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Student_agentAdmissionAssigneeId_organizationId_fkey"
    FOREIGN KEY ("agentAdmissionAssigneeId", "organizationId")
    REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Student_agentAssignmentCancelledById_organizationId_fkey"
    FOREIGN KEY ("agentAssignmentCancelledById", "organizationId")
    REFERENCES "User"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Student_agentCountryIdSnapshot_fkey"
    FOREIGN KEY ("agentCountryIdSnapshot") REFERENCES "Country"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Student_agentCollegeIdSnapshot_organizationId_fkey"
    FOREIGN KEY ("agentCollegeIdSnapshot", "organizationId")
    REFERENCES "College"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Student_organizationId_agentId_agentAssignmentCancelledAt_idx"
  ON "Student"("organizationId", "agentId", "agentAssignmentCancelledAt");
CREATE INDEX "Student_organizationId_agentAdmissionAssigneeId_agentAssignmentCancelledAt_idx"
  ON "Student"("organizationId", "agentAdmissionAssigneeId", "agentAssignmentCancelledAt");

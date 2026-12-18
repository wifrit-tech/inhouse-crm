-- Enforce tenant ownership across leads and their related records.
-- Constraints are installed NOT VALID first so new writes are protected immediately;
-- validation fails visibly if existing rows contain cross-tenant references.

CREATE UNIQUE INDEX IF NOT EXISTS "Lead_id_organizationId_key"
  ON "Lead"("id", "organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "Branch_id_organizationId_key"
  ON "Branch"("id", "organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "CallLog_id_organizationId_key"
  ON "CallLog"("id", "organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "IntegrationAccount_id_organizationId_key"
  ON "IntegrationAccount"("id", "organizationId");

ALTER TABLE "LeadAssignment" DROP CONSTRAINT IF EXISTS "LeadAssignment_leadId_fkey";
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_employeeId_organizationId_fkey"
  FOREIGN KEY ("employeeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_assignedBy_organizationId_fkey"
  FOREIGN KEY ("assignedBy", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadAssignment" ADD CONSTRAINT "LeadAssignment_branchId_organizationId_fkey"
  FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "LeadBranchHistory" DROP CONSTRAINT IF EXISTS "LeadBranchHistory_leadId_fkey";
ALTER TABLE "LeadBranchHistory" ADD CONSTRAINT "LeadBranchHistory_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadBranchHistory" ADD CONSTRAINT "LeadBranchHistory_previousBranch_organization_state_fkey"
  FOREIGN KEY ("previousBranchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadBranchHistory" ADD CONSTRAINT "LeadBranchHistory_newBranch_organization_state_fkey"
  FOREIGN KEY ("newBranchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadBranchHistory" ADD CONSTRAINT "LeadBranchHistory_changedBy_organizationId_fkey"
  FOREIGN KEY ("changedBy", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "LeadActivity" DROP CONSTRAINT IF EXISTS "LeadActivity_leadId_fkey";
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_actorUserId_organizationId_fkey"
  FOREIGN KEY ("actorUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "LeadNote" DROP CONSTRAINT IF EXISTS "LeadNote_leadId_fkey";
ALTER TABLE "LeadNote" ADD CONSTRAINT "LeadNote_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadNote" ADD CONSTRAINT "LeadNote_authorUserId_organizationId_fkey"
  FOREIGN KEY ("authorUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "LeadFollowUp" DROP CONSTRAINT IF EXISTS "LeadFollowUp_leadId_fkey";
ALTER TABLE "LeadFollowUp" ADD CONSTRAINT "LeadFollowUp_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "LeadFollowUp" ADD CONSTRAINT "LeadFollowUp_employeeId_organizationId_fkey"
  FOREIGN KEY ("employeeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "LeadDocument" DROP CONSTRAINT IF EXISTS "LeadDocument_leadId_fkey";
ALTER TABLE "LeadDocument" ADD CONSTRAINT "LeadDocument_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "ExternalLeadReference" DROP CONSTRAINT IF EXISTS "ExternalLeadReference_leadId_fkey";
ALTER TABLE "ExternalLeadReference" ADD CONSTRAINT "ExternalLeadReference_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "ExternalLeadReference" ADD CONSTRAINT "ExternalLeadReference_integrationAccountId_organizationId_fkey"
  FOREIGN KEY ("integrationAccountId", "organizationId") REFERENCES "IntegrationAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_integrationAccountId_organizationId_fkey"
  FOREIGN KEY ("integrationAccountId", "organizationId") REFERENCES "IntegrationAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "IntegrationSyncLog" ADD CONSTRAINT "IntegrationSyncLog_integrationAccountId_organizationId_fkey"
  FOREIGN KEY ("integrationAccountId", "organizationId") REFERENCES "IntegrationAccount"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "CallLog" DROP CONSTRAINT IF EXISTS "CallLog_leadId_fkey";
ALTER TABLE "CallLog" ADD CONSTRAINT "CallLog_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "CallLog" ADD CONSTRAINT "CallLog_branchId_organizationId_fkey"
  FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "CallLog" ADD CONSTRAINT "CallLog_employeeId_organizationId_fkey"
  FOREIGN KEY ("employeeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_callLogId_organizationId_fkey"
  FOREIGN KEY ("callLogId", "organizationId") REFERENCES "CallLog"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_branchId_organizationId_fkey"
  FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "CallRecording" ADD CONSTRAINT "CallRecording_employeeId_organizationId_fkey"
  FOREIGN KEY ("employeeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "LeadAssignment" VALIDATE CONSTRAINT "LeadAssignment_leadId_organizationId_fkey";
ALTER TABLE "LeadAssignment" VALIDATE CONSTRAINT "LeadAssignment_employeeId_organizationId_fkey";
ALTER TABLE "LeadAssignment" VALIDATE CONSTRAINT "LeadAssignment_assignedBy_organizationId_fkey";
ALTER TABLE "LeadAssignment" VALIDATE CONSTRAINT "LeadAssignment_branchId_organizationId_fkey";
ALTER TABLE "LeadBranchHistory" VALIDATE CONSTRAINT "LeadBranchHistory_leadId_organizationId_fkey";
ALTER TABLE "LeadBranchHistory" VALIDATE CONSTRAINT "LeadBranchHistory_previousBranch_organization_state_fkey";
ALTER TABLE "LeadBranchHistory" VALIDATE CONSTRAINT "LeadBranchHistory_newBranch_organization_state_fkey";
ALTER TABLE "LeadBranchHistory" VALIDATE CONSTRAINT "LeadBranchHistory_changedBy_organizationId_fkey";
ALTER TABLE "LeadActivity" VALIDATE CONSTRAINT "LeadActivity_leadId_organizationId_fkey";
ALTER TABLE "LeadActivity" VALIDATE CONSTRAINT "LeadActivity_actorUserId_organizationId_fkey";
ALTER TABLE "LeadNote" VALIDATE CONSTRAINT "LeadNote_leadId_organizationId_fkey";
ALTER TABLE "LeadNote" VALIDATE CONSTRAINT "LeadNote_authorUserId_organizationId_fkey";
ALTER TABLE "LeadFollowUp" VALIDATE CONSTRAINT "LeadFollowUp_leadId_organizationId_fkey";
ALTER TABLE "LeadFollowUp" VALIDATE CONSTRAINT "LeadFollowUp_employeeId_organizationId_fkey";
ALTER TABLE "LeadDocument" VALIDATE CONSTRAINT "LeadDocument_leadId_organizationId_fkey";
ALTER TABLE "ExternalLeadReference" VALIDATE CONSTRAINT "ExternalLeadReference_leadId_organizationId_fkey";
ALTER TABLE "ExternalLeadReference" VALIDATE CONSTRAINT "ExternalLeadReference_integrationAccountId_organizationId_fkey";
ALTER TABLE "WebhookEvent" VALIDATE CONSTRAINT "WebhookEvent_integrationAccountId_organizationId_fkey";
ALTER TABLE "IntegrationSyncLog" VALIDATE CONSTRAINT "IntegrationSyncLog_integrationAccountId_organizationId_fkey";
ALTER TABLE "CallLog" VALIDATE CONSTRAINT "CallLog_leadId_organizationId_fkey";
ALTER TABLE "CallLog" VALIDATE CONSTRAINT "CallLog_branchId_organizationId_fkey";
ALTER TABLE "CallLog" VALIDATE CONSTRAINT "CallLog_employeeId_organizationId_fkey";
ALTER TABLE "CallRecording" VALIDATE CONSTRAINT "CallRecording_callLogId_organizationId_fkey";
ALTER TABLE "CallRecording" VALIDATE CONSTRAINT "CallRecording_leadId_organizationId_fkey";
ALTER TABLE "CallRecording" VALIDATE CONSTRAINT "CallRecording_branchId_organizationId_fkey";
ALTER TABLE "CallRecording" VALIDATE CONSTRAINT "CallRecording_employeeId_organizationId_fkey";

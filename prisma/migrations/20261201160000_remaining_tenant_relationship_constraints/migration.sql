-- Enforce organization ownership for remaining cross-model relationships.
-- Existing inconsistent rows cause the migration to stop; no business records
-- are deleted or reassigned. TeamMember.organizationId is derived from Team.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "TeamMember" tm JOIN "Team" t ON t.id=tm."teamId" JOIN "User" u ON u.id=tm."userId" WHERE t."organizationId" <> u."organizationId") THEN
    RAISE EXCEPTION 'Cross-organization TeamMember rows exist; review TeamMember teamId/userId before migration';
  ELSIF EXISTS (SELECT 1 FROM "User" u JOIN "CustomRole" r ON r.id=u."customRoleId" WHERE u."customRoleId" IS NOT NULL AND r."organizationId" <> u."organizationId") THEN
    RAISE EXCEPTION 'Cross-organization User.customRoleId references exist; review User and CustomRole records before migration';
  ELSIF EXISTS (SELECT 1 FROM "Contact" c JOIN "Lead" l ON l.id=c."leadId" WHERE c."leadId" IS NOT NULL AND c."organizationId" <> l."organizationId") THEN
    RAISE EXCEPTION 'Cross-organization Contact.leadId references exist; review Contact and Lead records before migration';
  ELSIF EXISTS (SELECT 1 FROM "Deal" d JOIN "Contact" c ON c.id=d."contactId" WHERE d."contactId" IS NOT NULL AND d."organizationId" <> c."organizationId") THEN
    RAISE EXCEPTION 'Cross-organization Deal.contactId references exist; review Deal and Contact records before migration';
  ELSIF EXISTS (SELECT 1 FROM "Deal" d JOIN "Branch" b ON b.id=d."branchId" WHERE d."branchId" IS NOT NULL AND d."organizationId" <> b."organizationId") THEN
    RAISE EXCEPTION 'Cross-organization Deal.branchId references exist; review Deal and Branch records before migration';
  ELSIF EXISTS (SELECT 1 FROM "Deal" d JOIN "SalesPipeline" p ON p.id=d."pipelineId" WHERE d."pipelineId" IS NOT NULL AND d."organizationId" <> p."organizationId") THEN
    RAISE EXCEPTION 'Cross-organization Deal.pipelineId references exist; review Deal and SalesPipeline records before migration';
  ELSIF EXISTS (SELECT 1 FROM "Deal" d JOIN "DealStage" s ON s.id=d."stageId" WHERE d."stageId" IS NOT NULL AND (d."pipelineId" IS NULL OR d."pipelineId" <> s."pipelineId")) THEN
    RAISE EXCEPTION 'Invalid Deal.stageId/pipelineId pairing exists; review Deal and DealStage records before migration';
  ELSIF EXISTS (SELECT 1 FROM "AuditLog" a JOIN "User" u ON u.id=a."actorUserId" WHERE a."actorUserId" IS NOT NULL AND a."organizationId" <> u."organizationId") THEN
    RAISE EXCEPTION 'Cross-organization AuditLog.actorUserId references exist; review AuditLog and User records before migration';
  ELSIF EXISTS (SELECT 1 FROM "AutomationExecution" e LEFT JOIN "AutomationRule" r ON r.id=e."ruleId" WHERE r.id IS NULL OR e."organizationId" <> r."organizationId") THEN
    RAISE EXCEPTION 'Orphaned or cross-organization AutomationExecution.ruleId references exist; review execution and rule records before migration';
  ELSIF EXISTS (SELECT 1 FROM "Notification" n LEFT JOIN "User" u ON u.id=n."userId" WHERE n."userId" IS NOT NULL AND (u.id IS NULL OR n."organizationId" <> u."organizationId")) THEN
    RAISE EXCEPTION 'Orphaned or cross-organization Notification.userId references exist; review Notification and User records before migration';
  END IF;
END $$;

ALTER TABLE "TeamMember" ADD COLUMN "organizationId" TEXT;
UPDATE "TeamMember" tm
SET "organizationId" = t."organizationId"
FROM "Team" t
WHERE t.id = tm."teamId";
ALTER TABLE "TeamMember" ALTER COLUMN "organizationId" SET NOT NULL;

CREATE UNIQUE INDEX "Team_id_organizationId_key" ON "Team"("id", "organizationId");
CREATE UNIQUE INDEX "CustomRole_id_organizationId_key" ON "CustomRole"("id", "organizationId");
CREATE UNIQUE INDEX "Contact_id_organizationId_key" ON "Contact"("id", "organizationId");
CREATE UNIQUE INDEX "Contact_leadId_organizationId_key" ON "Contact"("leadId", "organizationId");
CREATE UNIQUE INDEX "SalesPipeline_id_organizationId_key" ON "SalesPipeline"("id", "organizationId");
CREATE UNIQUE INDEX "DealStage_id_pipelineId_key" ON "DealStage"("id", "pipelineId");
CREATE UNIQUE INDEX "AutomationRule_id_organizationId_key" ON "AutomationRule"("id", "organizationId");

ALTER TABLE "TeamMember" DROP CONSTRAINT "TeamMember_teamId_fkey";
ALTER TABLE "TeamMember" DROP CONSTRAINT "TeamMember_userId_fkey";
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_teamId_organizationId_fkey"
  FOREIGN KEY ("teamId", "organizationId") REFERENCES "Team"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_userId_organizationId_fkey"
  FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;

ALTER TABLE "User" DROP CONSTRAINT "User_customRoleId_fkey";
ALTER TABLE "User" ADD CONSTRAINT "User_customRoleId_organizationId_fkey"
  FOREIGN KEY ("customRoleId", "organizationId") REFERENCES "CustomRole"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "Contact" DROP CONSTRAINT "Contact_leadId_fkey";
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_leadId_organizationId_fkey"
  FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "BranchUser" DROP CONSTRAINT "BranchUser_branchId_fkey";

ALTER TABLE "Deal" DROP CONSTRAINT "Deal_contactId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT "Deal_branchId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT "Deal_pipelineId_fkey";
ALTER TABLE "Deal" DROP CONSTRAINT "Deal_stageId_fkey";
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_contactId_organizationId_fkey"
  FOREIGN KEY ("contactId", "organizationId") REFERENCES "Contact"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_pipelineId_organizationId_fkey"
  FOREIGN KEY ("pipelineId", "organizationId") REFERENCES "SalesPipeline"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_stageId_pipelineId_fkey"
  FOREIGN KEY ("stageId", "pipelineId") REFERENCES "DealStage"("id", "pipelineId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_stage_requires_pipeline_check"
  CHECK ("stageId" IS NULL OR "pipelineId" IS NOT NULL) NOT VALID;

ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_actorUserId_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_organizationId_fkey"
  FOREIGN KEY ("actorUserId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "AutomationExecution" ADD CONSTRAINT "AutomationExecution_ruleId_organizationId_fkey"
  FOREIGN KEY ("ruleId", "organizationId") REFERENCES "AutomationRule"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_organizationId_fkey"
  FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "TeamMember" VALIDATE CONSTRAINT "TeamMember_organizationId_fkey";
ALTER TABLE "TeamMember" VALIDATE CONSTRAINT "TeamMember_teamId_organizationId_fkey";
ALTER TABLE "TeamMember" VALIDATE CONSTRAINT "TeamMember_userId_organizationId_fkey";
ALTER TABLE "User" VALIDATE CONSTRAINT "User_customRoleId_organizationId_fkey";
ALTER TABLE "Contact" VALIDATE CONSTRAINT "Contact_leadId_organizationId_fkey";
ALTER TABLE "Deal" VALIDATE CONSTRAINT "Deal_contactId_organizationId_fkey";
ALTER TABLE "Deal" VALIDATE CONSTRAINT "Deal_pipelineId_organizationId_fkey";
ALTER TABLE "Deal" VALIDATE CONSTRAINT "Deal_stageId_pipelineId_fkey";
ALTER TABLE "Deal" VALIDATE CONSTRAINT "Deal_stage_requires_pipeline_check";
ALTER TABLE "AuditLog" VALIDATE CONSTRAINT "AuditLog_actorUserId_organizationId_fkey";
ALTER TABLE "AutomationExecution" VALIDATE CONSTRAINT "AutomationExecution_ruleId_organizationId_fkey";
ALTER TABLE "Notification" VALIDATE CONSTRAINT "Notification_userId_organizationId_fkey";

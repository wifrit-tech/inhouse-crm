/*
  Warnings:

  - You are about to drop the column `status` on the `Lead` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "AutomationExecution" DROP CONSTRAINT "AutomationExecution_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "AutomationRule" DROP CONSTRAINT "AutomationRule_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "CallLog" DROP CONSTRAINT "CallLog_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "CallRecording" DROP CONSTRAINT "CallRecording_callLogId_fkey";

-- DropForeignKey
ALTER TABLE "CallRecording" DROP CONSTRAINT "CallRecording_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "ExternalLeadReference" DROP CONSTRAINT "ExternalLeadReference_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "IntegrationSyncLog" DROP CONSTRAINT "IntegrationSyncLog_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_campaignId_fkey";

-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_sourceId_fkey";

-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_statusId_fkey";

-- DropForeignKey
ALTER TABLE "LeadActivity" DROP CONSTRAINT "LeadActivity_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "LeadAssignment" DROP CONSTRAINT "LeadAssignment_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "LeadBranchHistory" DROP CONSTRAINT "LeadBranchHistory_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "LeadDocument" DROP CONSTRAINT "LeadDocument_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "LeadFollowUp" DROP CONSTRAINT "LeadFollowUp_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "LeadImportJob" DROP CONSTRAINT "LeadImportJob_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "LeadNote" DROP CONSTRAINT "LeadNote_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "WebhookEvent" DROP CONSTRAINT "WebhookEvent_organizationId_fkey";

-- DropIndex
DROP INDEX "Lead_organizationId_normalizedEmail_idx";

-- DropIndex
DROP INDEX "User_organizationId_status_idx";

-- AlterTable
ALTER TABLE "Lead" DROP COLUMN "status";

-- The tenant composite constraint already exists from the earlier migration.
-- Remove the redundant CSV-era constraint instead of renaming it over that constraint.
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_csv_source_fkey";

-- RenameForeignKey
ALTER TABLE "LeadBranchHistory" RENAME CONSTRAINT "LeadBranchHistory_newBranch_organization_state_fkey" TO "LeadBranchHistory_newBranchId_organizationId_fkey";

-- RenameForeignKey
ALTER TABLE "LeadBranchHistory" RENAME CONSTRAINT "LeadBranchHistory_previousBranch_organization_state_fkey" TO "LeadBranchHistory_previousBranchId_organizationId_fkey";

-- AddForeignKey
ALTER TABLE "LeadImportJob" ADD CONSTRAINT "LeadImportJob_createdBy_organizationId_fkey" FOREIGN KEY ("createdBy", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "MetaWebhookEvent_organizationId_connectionId_externalEventId_ke" RENAME TO "MetaWebhookEvent_organizationId_connectionId_externalEventI_key";

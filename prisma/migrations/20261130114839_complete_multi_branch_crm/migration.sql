/*
 Warnings:
 
 - A unique constraint covering the columns `[leadId]` on the table `Contact` will be added. If there are existing duplicate values, this will fail.
 - A unique constraint covering the columns `[id,organizationId]` on the table `User` will be added. If there are existing duplicate values, this will fail.
 
 */
-- CreateEnum
CREATE TYPE "LeadPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "LeadAssignmentType" AS ENUM ('MANUAL', 'ROUND_ROBIN', 'AUTO_TRANSFER');

-- CreateEnum
CREATE TYPE "IntegrationPlatform" AS ENUM (
    'META',
    'INSTAGRAM',
    'WHATSAPP',
    'GOOGLE_ADS',
    'LINKEDIN',
    'WEBSITE',
    'PARTNER'
);

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM (
    'PENDING',
    'PROCESSING',
    'SUCCEEDED',
    'FAILED',
    'IGNORED'
);

-- CreateEnum
CREATE TYPE "CallType" AS ENUM ('INBOUND', 'OUTBOUND', 'MISSED');

-- CreateEnum
CREATE TYPE "RecordingStatus" AS ENUM ('PENDING', 'AVAILABLE', 'FAILED', 'DELETED');

-- AlterTable
ALTER TABLE
    "Contact"
ADD
    COLUMN "leadId" TEXT;

-- AlterTable
ALTER TABLE
    "Deal"
ADD
    COLUMN "branchId" TEXT,
ADD
    COLUMN "contactId" TEXT,
ADD
    COLUMN "pipelineId" TEXT,
ADD
    COLUMN "stageId" TEXT;

-- AlterTable
ALTER TABLE
    "Lead"
ADD
    COLUMN "alternatePhone" TEXT,
ADD
    COLUMN "assignedEmployeeId" TEXT,
ADD
    COLUMN "branchId" TEXT,
ADD
    COLUMN "campaignId" TEXT,
ADD
    COLUMN "city" TEXT,
ADD
    COLUMN "countryId" TEXT,
ADD
    COLUMN "deletedAt" TIMESTAMP(3),
ADD
    COLUMN "lostReason" TEXT,
ADD
    COLUMN "phone" TEXT,
ADD
    COLUMN "pincode" TEXT,
ADD
    COLUMN "priority" "LeadPriority" NOT NULL DEFAULT 'MEDIUM',
ADD
    COLUMN "qualificationStatus" TEXT,
ADD
    COLUMN "sourceId" TEXT,
ADD
    COLUMN "stateId" TEXT,
ADD
    COLUMN "statusId" TEXT;

-- CreateTable
CREATE TABLE "Country" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isoCode" TEXT NOT NULL,
    "phoneCode" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Country_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "State" (
    "id" TEXT NOT NULL,
    "countryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stateCode" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "State_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Branch" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "stateId" TEXT NOT NULL,
    "branchName" TEXT NOT NULL,
    "branchCode" TEXT NOT NULL,
    "address" TEXT,
    "city" TEXT,
    "pincode" TEXT,
    "contactNumber" TEXT,
    "email" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BranchUser" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BranchUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadSource" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "LeadSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadCampaign" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "externalCampaignId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "LeadCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadStatus" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "LeadStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadAssignment" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "branchId" TEXT,
    "employeeId" TEXT,
    "assignedBy" TEXT,
    "assignmentType" "LeadAssignmentType" NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unassignedAt" TIMESTAMP(3),
    "assignmentReason" TEXT,
    CONSTRAINT "LeadAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadBranchHistory" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "previousBranchId" TEXT,
    "newBranchId" TEXT,
    "previousStateId" TEXT,
    "newStateId" TEXT,
    "changedBy" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    CONSTRAINT "LeadBranchHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadActivity" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeadActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadNote" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "authorUserId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LeadNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadFollowUp" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "outcome" TEXT,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "LeadFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadDocument" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "cloudinaryPublicId" TEXT NOT NULL,
    "secureUrl" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "format" TEXT,
    "mimeType" TEXT,
    "fileSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LeadDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadImportJob" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdBy" TEXT,
    "sourceFileName" TEXT NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "LeadImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadImportRow" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "errorDetails" TEXT,
    CONSTRAINT "LeadImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationAccount" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "platform" "IntegrationPlatform" NOT NULL,
    "externalAccountId" TEXT NOT NULL,
    "name" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "IntegrationAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationCredential" (
    "id" TEXT NOT NULL,
    "integrationAccountId" TEXT NOT NULL,
    "secretCipher" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IntegrationCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "integrationAccountId" TEXT,
    "externalEventId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "errorDetails" TEXT,
    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationSyncLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "integrationAccountId" TEXT,
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "errorDetails" TEXT,
    CONSTRAINT "IntegrationSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalLeadReference" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "integrationAccountId" TEXT,
    "platform" "IntegrationPlatform" NOT NULL,
    "externalLeadId" TEXT NOT NULL,
    "campaignExternalId" TEXT,
    "adExternalId" TEXT,
    "formExternalId" TEXT,
    CONSTRAINT "ExternalLeadReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "branchId" TEXT,
    "leadId" TEXT,
    "employeeId" TEXT,
    "provider" TEXT NOT NULL,
    "providerCallId" TEXT,
    "callType" "CallType" NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "callStatus" TEXT NOT NULL,
    "callOutcome" TEXT,
    "duration" INTEGER,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CallLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallRecording" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "branchId" TEXT,
    "leadId" TEXT,
    "callLogId" TEXT NOT NULL,
    "employeeId" TEXT,
    "providerRecordingId" TEXT,
    "cloudinaryPublicId" TEXT NOT NULL,
    "secureUrl" TEXT NOT NULL,
    "recordingUrl" TEXT,
    "resourceType" TEXT NOT NULL,
    "format" TEXT,
    "mimeType" TEXT,
    "fileSize" INTEGER,
    "duration" INTEGER,
    "recordingStatus" "RecordingStatus" NOT NULL DEFAULT 'PENDING',
    "uploadedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CallRecording_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesPipeline" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "SalesPipeline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DealStage" (
    "id" TEXT NOT NULL,
    "pipelineId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    CONSTRAINT "DealStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DealActivity" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DealActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AutomationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationExecution" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "errorDetails" TEXT,
    CONSTRAINT "AutomationExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationLog" (
    "id" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AutomationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Country_isoCode_key" ON "Country"("isoCode");

-- CreateIndex
CREATE INDEX "State_countryId_idx" ON "State"("countryId");

-- CreateIndex
CREATE UNIQUE INDEX "State_countryId_stateCode_key" ON "State"("countryId", "stateCode");

-- CreateIndex
CREATE UNIQUE INDEX "State_id_countryId_key" ON "State"("id", "countryId");

-- CreateIndex
CREATE INDEX "Branch_organizationId_stateId_idx" ON "Branch"("organizationId", "stateId");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_organizationId_branchCode_key" ON "Branch"("organizationId", "branchCode");

-- CreateIndex
CREATE UNIQUE INDEX "Branch_id_organizationId_stateId_key" ON "Branch"("id", "organizationId", "stateId");

-- CreateIndex
CREATE INDEX "BranchUser_organizationId_userId_idx" ON "BranchUser"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "BranchUser_branchId_userId_key" ON "BranchUser"("branchId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "LeadSource_organizationId_code_key" ON "LeadSource"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "LeadCampaign_organizationId_externalCampaignId_key" ON "LeadCampaign"("organizationId", "externalCampaignId");

-- CreateIndex
CREATE UNIQUE INDEX "LeadStatus_organizationId_code_key" ON "LeadStatus"("organizationId", "code");

-- CreateIndex
CREATE INDEX "LeadAssignment_organizationId_branchId_employeeId_assignedA_idx" ON "LeadAssignment"(
    "organizationId",
    "branchId",
    "employeeId",
    "assignedAt"
);

-- CreateIndex
CREATE INDEX "LeadAssignment_leadId_assignedAt_idx" ON "LeadAssignment"("leadId", "assignedAt");

-- CreateIndex
CREATE INDEX "LeadBranchHistory_leadId_changedAt_idx" ON "LeadBranchHistory"("leadId", "changedAt");

-- CreateIndex
CREATE INDEX "LeadActivity_leadId_createdAt_idx" ON "LeadActivity"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "LeadNote_leadId_createdAt_idx" ON "LeadNote"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "LeadFollowUp_organizationId_employeeId_dueAt_idx" ON "LeadFollowUp"("organizationId", "employeeId", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "LeadDocument_organizationId_cloudinaryPublicId_key" ON "LeadDocument"("organizationId", "cloudinaryPublicId");

-- CreateIndex
CREATE INDEX "LeadImportJob_organizationId_createdAt_idx" ON "LeadImportJob"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LeadImportRow_jobId_rowNumber_key" ON "LeadImportRow"("jobId", "rowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationAccount_organizationId_platform_externalAccountI_key" ON "IntegrationAccount"(
    "organizationId",
    "platform",
    "externalAccountId"
);

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_organizationId_externalEventId_key" ON "WebhookEvent"("organizationId", "externalEventId");

-- CreateIndex
CREATE INDEX "IntegrationSyncLog_organizationId_startedAt_idx" ON "IntegrationSyncLog"("organizationId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalLeadReference_organizationId_platform_externalLeadI_key" ON "ExternalLeadReference"("organizationId", "platform", "externalLeadId");

-- CreateIndex
CREATE INDEX "CallLog_organizationId_branchId_employeeId_startedAt_idx" ON "CallLog"(
    "organizationId",
    "branchId",
    "employeeId",
    "startedAt"
);

-- CreateIndex
CREATE UNIQUE INDEX "CallLog_organizationId_provider_providerCallId_key" ON "CallLog"("organizationId", "provider", "providerCallId");

-- CreateIndex
CREATE UNIQUE INDEX "CallRecording_organizationId_cloudinaryPublicId_key" ON "CallRecording"("organizationId", "cloudinaryPublicId");

-- CreateIndex
CREATE UNIQUE INDEX "CallRecording_organizationId_providerRecordingId_key" ON "CallRecording"("organizationId", "providerRecordingId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesPipeline_organizationId_name_key" ON "SalesPipeline"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "DealStage_pipelineId_code_key" ON "DealStage"("pipelineId", "code");

-- CreateIndex
CREATE INDEX "DealActivity_dealId_createdAt_idx" ON "DealActivity"("dealId", "createdAt");

-- CreateIndex
CREATE INDEX "AutomationExecution_organizationId_startedAt_idx" ON "AutomationExecution"("organizationId", "startedAt");

-- CreateIndex
CREATE INDEX "Notification_organizationId_userId_readAt_idx" ON "Notification"("organizationId", "userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_leadId_key" ON "Contact"("leadId");

-- CreateIndex
CREATE INDEX "Deal_organizationId_branchId_pipelineId_stageId_idx" ON "Deal"(
    "organizationId",
    "branchId",
    "pipelineId",
    "stageId"
);

-- CreateIndex
CREATE INDEX "Lead_organizationId_branchId_assignedEmployeeId_idx" ON "Lead"(
    "organizationId",
    "branchId",
    "assignedEmployeeId"
);

-- CreateIndex
CREATE INDEX "Lead_organizationId_phone_idx" ON "Lead"("organizationId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "User_id_organizationId_key" ON "User"("id", "organizationId");

-- AddForeignKey
ALTER TABLE
    "Lead"
ADD
    CONSTRAINT "Lead_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Lead"
ADD
    CONSTRAINT "Lead_stateId_countryId_fkey" FOREIGN KEY ("stateId", "countryId") REFERENCES "State"("id", "countryId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Lead"
ADD
    CONSTRAINT "Lead_branchId_organizationId_stateId_fkey" FOREIGN KEY ("branchId", "organizationId", "stateId") REFERENCES "Branch"("id", "organizationId", "stateId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Lead"
ADD
    CONSTRAINT "Lead_assignedEmployeeId_organizationId_fkey" FOREIGN KEY ("assignedEmployeeId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Lead"
ADD
    CONSTRAINT "Lead_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "LeadSource"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Lead"
ADD
    CONSTRAINT "Lead_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "LeadCampaign"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Lead"
ADD
    CONSTRAINT "Lead_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "LeadStatus"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Contact"
ADD
    CONSTRAINT "Contact_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Deal"
ADD
    CONSTRAINT "Deal_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Deal"
ADD
    CONSTRAINT "Deal_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Deal"
ADD
    CONSTRAINT "Deal_pipelineId_fkey" FOREIGN KEY ("pipelineId") REFERENCES "SalesPipeline"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Deal"
ADD
    CONSTRAINT "Deal_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "DealStage"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "State"
ADD
    CONSTRAINT "State_countryId_fkey" FOREIGN KEY ("countryId") REFERENCES "Country"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Branch"
ADD
    CONSTRAINT "Branch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "Branch"
ADD
    CONSTRAINT "Branch_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "State"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "BranchUser"
ADD
    CONSTRAINT "BranchUser_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "BranchUser"
ADD
    CONSTRAINT "BranchUser_userId_organizationId_fkey" FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "BranchUser"
ADD
    CONSTRAINT "BranchUser_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadSource"
ADD
    CONSTRAINT "LeadSource_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadCampaign"
ADD
    CONSTRAINT "LeadCampaign_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadStatus"
ADD
    CONSTRAINT "LeadStatus_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadAssignment"
ADD
    CONSTRAINT "LeadAssignment_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadBranchHistory"
ADD
    CONSTRAINT "LeadBranchHistory_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadActivity"
ADD
    CONSTRAINT "LeadActivity_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadNote"
ADD
    CONSTRAINT "LeadNote_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadFollowUp"
ADD
    CONSTRAINT "LeadFollowUp_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadDocument"
ADD
    CONSTRAINT "LeadDocument_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "LeadImportRow"
ADD
    CONSTRAINT "LeadImportRow_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "LeadImportJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "IntegrationAccount"
ADD
    CONSTRAINT "IntegrationAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "IntegrationCredential"
ADD
    CONSTRAINT "IntegrationCredential_integrationAccountId_fkey" FOREIGN KEY ("integrationAccountId") REFERENCES "IntegrationAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "ExternalLeadReference"
ADD
    CONSTRAINT "ExternalLeadReference_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "CallLog"
ADD
    CONSTRAINT "CallLog_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "CallRecording"
ADD
    CONSTRAINT "CallRecording_callLogId_fkey" FOREIGN KEY ("callLogId") REFERENCES "CallLog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "SalesPipeline"
ADD
    CONSTRAINT "SalesPipeline_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "DealStage"
ADD
    CONSTRAINT "DealStage_pipelineId_fkey" FOREIGN KEY ("pipelineId") REFERENCES "SalesPipeline"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "DealActivity"
ADD
    CONSTRAINT "DealActivity_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE
    "AutomationLog"
ADD
    CONSTRAINT "AutomationLog_executionId_fkey" FOREIGN KEY ("executionId") REFERENCES "AutomationExecution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enable tenant isolation for every newly introduced organization-scoped table.
-- Tables without an organizationId are protected through their parent record.
ALTER TABLE
    "LeadAssignment"
ADD
    CONSTRAINT "LeadAssignment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "LeadBranchHistory"
ADD
    CONSTRAINT "LeadBranchHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "LeadActivity"
ADD
    CONSTRAINT "LeadActivity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "LeadNote"
ADD
    CONSTRAINT "LeadNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "LeadFollowUp"
ADD
    CONSTRAINT "LeadFollowUp_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "LeadDocument"
ADD
    CONSTRAINT "LeadDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "LeadImportJob"
ADD
    CONSTRAINT "LeadImportJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "WebhookEvent"
ADD
    CONSTRAINT "WebhookEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "IntegrationSyncLog"
ADD
    CONSTRAINT "IntegrationSyncLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "ExternalLeadReference"
ADD
    CONSTRAINT "ExternalLeadReference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "CallLog"
ADD
    CONSTRAINT "CallLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "CallRecording"
ADD
    CONSTRAINT "CallRecording_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "AutomationRule"
ADD
    CONSTRAINT "AutomationRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "AutomationExecution"
ADD
    CONSTRAINT "AutomationExecution_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "Notification"
ADD
    CONSTRAINT "Notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE
    "LeadImportRow" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_import_row_isolation ON "LeadImportRow" USING (
    EXISTS (
        SELECT
            1
        FROM
            "LeadImportJob" j
        WHERE
            j."id" = "LeadImportRow"."jobId"
            AND j."organizationId" = public.crm_current_organization_id()
    )
) WITH CHECK (
    EXISTS (
        SELECT
            1
        FROM
            "LeadImportJob" j
        WHERE
            j."id" = "LeadImportRow"."jobId"
            AND j."organizationId" = public.crm_current_organization_id()
    )
);

ALTER TABLE
    "IntegrationCredential" ENABLE ROW LEVEL SECURITY;

CREATE POLICY integration_credential_isolation ON "IntegrationCredential" USING (
    EXISTS (
        SELECT
            1
        FROM
            "IntegrationAccount" a
        WHERE
            a."id" = "IntegrationCredential"."integrationAccountId"
            AND a."organizationId" = public.crm_current_organization_id()
    )
) WITH CHECK (
    EXISTS (
        SELECT
            1
        FROM
            "IntegrationAccount" a
        WHERE
            a."id" = "IntegrationCredential"."integrationAccountId"
            AND a."organizationId" = public.crm_current_organization_id()
    )
);

ALTER TABLE
    "DealStage" ENABLE ROW LEVEL SECURITY;

CREATE POLICY deal_stage_isolation ON "DealStage" USING (
    EXISTS (
        SELECT
            1
        FROM
            "SalesPipeline" p
        WHERE
            p."id" = "DealStage"."pipelineId"
            AND p."organizationId" = public.crm_current_organization_id()
    )
) WITH CHECK (
    EXISTS (
        SELECT
            1
        FROM
            "SalesPipeline" p
        WHERE
            p."id" = "DealStage"."pipelineId"
            AND p."organizationId" = public.crm_current_organization_id()
    )
);

ALTER TABLE
    "DealActivity" ENABLE ROW LEVEL SECURITY;

CREATE POLICY deal_activity_isolation ON "DealActivity" USING (
    EXISTS (
        SELECT
            1
        FROM
            "Deal" d
        WHERE
            d."id" = "DealActivity"."dealId"
            AND d."organizationId" = public.crm_current_organization_id()
    )
) WITH CHECK (
    EXISTS (
        SELECT
            1
        FROM
            "Deal" d
        WHERE
            d."id" = "DealActivity"."dealId"
            AND d."organizationId" = public.crm_current_organization_id()
    )
);

ALTER TABLE
    "AutomationLog" ENABLE ROW LEVEL SECURITY;

CREATE POLICY automation_log_isolation ON "AutomationLog" USING (
    EXISTS (
        SELECT
            1
        FROM
            "AutomationExecution" e
        WHERE
            e."id" = "AutomationLog"."executionId"
            AND e."organizationId" = public.crm_current_organization_id()
    )
) WITH CHECK (
    EXISTS (
        SELECT
            1
        FROM
            "AutomationExecution" e
        WHERE
            e."id" = "AutomationLog"."executionId"
            AND e."organizationId" = public.crm_current_organization_id()
    )
);

ALTER TABLE
    "Branch" ENABLE ROW LEVEL SECURITY;

CREATE POLICY branch_isolation ON "Branch" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "BranchUser" ENABLE ROW LEVEL SECURITY;

CREATE POLICY branch_user_isolation ON "BranchUser" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadSource" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_source_isolation ON "LeadSource" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadCampaign" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_campaign_isolation ON "LeadCampaign" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadStatus" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_status_isolation ON "LeadStatus" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadAssignment" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_assignment_isolation ON "LeadAssignment" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadBranchHistory" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_branch_history_isolation ON "LeadBranchHistory" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadActivity" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_activity_isolation ON "LeadActivity" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadNote" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_note_isolation ON "LeadNote" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadFollowUp" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_follow_up_isolation ON "LeadFollowUp" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadDocument" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_document_isolation ON "LeadDocument" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "LeadImportJob" ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_import_job_isolation ON "LeadImportJob" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "IntegrationAccount" ENABLE ROW LEVEL SECURITY;

CREATE POLICY integration_account_isolation ON "IntegrationAccount" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "WebhookEvent" ENABLE ROW LEVEL SECURITY;

CREATE POLICY webhook_event_isolation ON "WebhookEvent" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "IntegrationSyncLog" ENABLE ROW LEVEL SECURITY;

CREATE POLICY integration_sync_log_isolation ON "IntegrationSyncLog" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "ExternalLeadReference" ENABLE ROW LEVEL SECURITY;

CREATE POLICY external_lead_reference_isolation ON "ExternalLeadReference" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "CallLog" ENABLE ROW LEVEL SECURITY;

CREATE POLICY call_log_isolation ON "CallLog" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "CallRecording" ENABLE ROW LEVEL SECURITY;

CREATE POLICY call_recording_isolation ON "CallRecording" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "SalesPipeline" ENABLE ROW LEVEL SECURITY;

CREATE POLICY sales_pipeline_isolation ON "SalesPipeline" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "AutomationRule" ENABLE ROW LEVEL SECURITY;

CREATE POLICY automation_rule_isolation ON "AutomationRule" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "AutomationExecution" ENABLE ROW LEVEL SECURITY;

CREATE POLICY automation_execution_isolation ON "AutomationExecution" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

ALTER TABLE
    "Notification" ENABLE ROW LEVEL SECURITY;

CREATE POLICY notification_isolation ON "Notification" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);
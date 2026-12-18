-- Restore organization references that are not guaranteed by required parent relations.
ALTER TABLE "AutomationRule"
  ADD CONSTRAINT "AutomationRule_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "CallLog"
  ADD CONSTRAINT "CallLog_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "IntegrationSyncLog"
  ADD CONSTRAINT "IntegrationSyncLog_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "LeadImportJob"
  ADD CONSTRAINT "LeadImportJob_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "WebhookEvent"
  ADD CONSTRAINT "WebhookEvent_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE "AutomationRule"
  VALIDATE CONSTRAINT "AutomationRule_organizationId_fkey";
ALTER TABLE "CallLog"
  VALIDATE CONSTRAINT "CallLog_organizationId_fkey";
ALTER TABLE "IntegrationSyncLog"
  VALIDATE CONSTRAINT "IntegrationSyncLog_organizationId_fkey";
ALTER TABLE "LeadImportJob"
  VALIDATE CONSTRAINT "LeadImportJob_organizationId_fkey";
ALTER TABLE "Notification"
  VALIDATE CONSTRAINT "Notification_organizationId_fkey";
ALTER TABLE "WebhookEvent"
  VALIDATE CONSTRAINT "WebhookEvent_organizationId_fkey";

CREATE INDEX "User_organizationId_status_idx"
  ON "User"("organizationId", "status");

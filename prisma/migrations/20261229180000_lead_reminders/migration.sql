-- Reminders on leads, used by INTERNAL workspaces only. Adds one table and changes no existing row.
CREATE TABLE "LeadReminder" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "remindAt" TIMESTAMP(3) NOT NULL,
  "note" VARCHAR(500),
  -- Empty until the creator has been notified, so a reminder is sent only once.
  "notifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadReminder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeadReminder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeadReminder_leadId_organizationId_fkey" FOREIGN KEY ("leadId", "organizationId") REFERENCES "Lead"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LeadReminder_createdById_organizationId_fkey" FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "LeadReminder_id_organizationId_key" ON "LeadReminder"("id", "organizationId");
CREATE INDEX "LeadReminder_organizationId_leadId_remindAt_idx" ON "LeadReminder"("organizationId", "leadId", "remindAt");
CREATE INDEX "LeadReminder_organizationId_notifiedAt_remindAt_idx" ON "LeadReminder"("organizationId", "notifiedAt", "remindAt");

ALTER TABLE "LeadReminder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LeadReminder" FORCE ROW LEVEL SECURITY;
CREATE POLICY lead_reminder_isolation ON "LeadReminder" FOR ALL USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

REVOKE DELETE ON TABLE "LeadReminder" FROM crm_app;
GRANT SELECT, INSERT, UPDATE ON TABLE "LeadReminder" TO crm_app;

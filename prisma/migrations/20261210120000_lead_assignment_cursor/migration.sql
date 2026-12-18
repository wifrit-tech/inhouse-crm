CREATE TABLE "LeadAssignmentCursor" (
    "organizationId" TEXT NOT NULL,
    "lastAssignedUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LeadAssignmentCursor_pkey" PRIMARY KEY ("organizationId"),
    CONSTRAINT "LeadAssignmentCursor_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "LeadAssignmentCursor" ENABLE ROW LEVEL SECURITY;
CREATE POLICY lead_assignment_cursor_isolation ON "LeadAssignmentCursor"
  USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());

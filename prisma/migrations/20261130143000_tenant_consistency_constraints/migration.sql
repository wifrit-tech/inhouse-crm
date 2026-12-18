-- Tenant consistency constraints. No data is deleted or rewritten.
-- Existing owner relations must use the same organization as the owning record.
ALTER TABLE
  "Lead" DROP CONSTRAINT IF EXISTS "Lead_ownerId_fkey";

ALTER TABLE
  "Contact" DROP CONSTRAINT IF EXISTS "Contact_ownerId_fkey";

ALTER TABLE
  "Company" DROP CONSTRAINT IF EXISTS "Company_ownerId_fkey";

ALTER TABLE
  "Deal" DROP CONSTRAINT IF EXISTS "Deal_ownerId_fkey";

ALTER TABLE
  "Task" DROP CONSTRAINT IF EXISTS "Task_ownerId_fkey";

ALTER TABLE
  "Lead"
ADD
  CONSTRAINT "Lead_ownerId_organizationId_fkey" FOREIGN KEY ("ownerId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE
  "Contact"
ADD
  CONSTRAINT "Contact_ownerId_organizationId_fkey" FOREIGN KEY ("ownerId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE
  "Company"
ADD
  CONSTRAINT "Company_ownerId_organizationId_fkey" FOREIGN KEY ("ownerId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE
  "Deal"
ADD
  CONSTRAINT "Deal_ownerId_organizationId_fkey" FOREIGN KEY ("ownerId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE
  "Task"
ADD
  CONSTRAINT "Task_ownerId_organizationId_fkey" FOREIGN KEY ("ownerId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- Branch access must belong to the same organization as the branch and user.
CREATE UNIQUE INDEX IF NOT EXISTS "Branch_id_organizationId_key" ON "Branch"("id", "organizationId");

ALTER TABLE
  "BranchUser"
ADD
  CONSTRAINT "BranchUser_branchId_organizationId_fkey" FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- Lead attribution dimensions must belong to the lead's organization.
CREATE UNIQUE INDEX IF NOT EXISTS "LeadSource_id_organizationId_key" ON "LeadSource"("id", "organizationId");

CREATE UNIQUE INDEX IF NOT EXISTS "LeadCampaign_id_organizationId_key" ON "LeadCampaign"("id", "organizationId");

CREATE UNIQUE INDEX IF NOT EXISTS "LeadStatus_id_organizationId_key" ON "LeadStatus"("id", "organizationId");

ALTER TABLE
  "Lead"
ADD
  CONSTRAINT "Lead_sourceId_organizationId_fkey" FOREIGN KEY ("sourceId", "organizationId") REFERENCES "LeadSource"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE
  "Lead"
ADD
  CONSTRAINT "Lead_campaignId_organizationId_fkey" FOREIGN KEY ("campaignId", "organizationId") REFERENCES "LeadCampaign"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

ALTER TABLE
  "Lead"
ADD
  CONSTRAINT "Lead_statusId_organizationId_fkey" FOREIGN KEY ("statusId", "organizationId") REFERENCES "LeadStatus"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- A deal branch must belong to the deal's organization.
ALTER TABLE
  "Deal"
ADD
  CONSTRAINT "Deal_branchId_organizationId_fkey" FOREIGN KEY ("branchId", "organizationId") REFERENCES "Branch"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- Validate existing rows after the additive constraints are installed.
ALTER TABLE
  "Lead" VALIDATE CONSTRAINT "Lead_ownerId_organizationId_fkey";

ALTER TABLE
  "Contact" VALIDATE CONSTRAINT "Contact_ownerId_organizationId_fkey";

ALTER TABLE
  "Company" VALIDATE CONSTRAINT "Company_ownerId_organizationId_fkey";

ALTER TABLE
  "Deal" VALIDATE CONSTRAINT "Deal_ownerId_organizationId_fkey";

ALTER TABLE
  "Task" VALIDATE CONSTRAINT "Task_ownerId_organizationId_fkey";

ALTER TABLE
  "BranchUser" VALIDATE CONSTRAINT "BranchUser_branchId_organizationId_fkey";

ALTER TABLE
  "Lead" VALIDATE CONSTRAINT "Lead_sourceId_organizationId_fkey";

ALTER TABLE
  "Lead" VALIDATE CONSTRAINT "Lead_campaignId_organizationId_fkey";

ALTER TABLE
  "Lead" VALIDATE CONSTRAINT "Lead_statusId_organizationId_fkey";

ALTER TABLE
  "Deal" VALIDATE CONSTRAINT "Deal_branchId_organizationId_fkey";
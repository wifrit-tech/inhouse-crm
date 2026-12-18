-- Add GOOGLE as a new platform value; existing enum values and rows are unchanged.
ALTER TYPE "IntegrationPlatform" ADD VALUE 'GOOGLE';

CREATE TABLE "IntegrationConnection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "platform" "IntegrationPlatform" NOT NULL,
    "externalAccountId" TEXT NOT NULL,
    "secretEncrypted" TEXT,
    "accessTokenEncrypted" TEXT,
    "defaultOwnerId" TEXT NOT NULL,
    "defaultAssignedToId" TEXT,
    "defaultBranchId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationConnection_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IntegrationConnection_organizationId_active_idx"
  ON "IntegrationConnection"("organizationId", "active");
CREATE UNIQUE INDEX "IntegrationConnection_id_organizationId_key"
  ON "IntegrationConnection"("id", "organizationId");
CREATE UNIQUE INDEX "IntegrationConnection_platform_externalAccountId_key"
  ON "IntegrationConnection"("platform", "externalAccountId");

ALTER TABLE "IntegrationConnection"
  ADD CONSTRAINT "IntegrationConnection_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IntegrationConnection"
  ADD CONSTRAINT "IntegrationConnection_defaultOwnerId_organizationId_fkey"
  FOREIGN KEY ("defaultOwnerId", "organizationId") REFERENCES "User"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IntegrationConnection"
  ADD CONSTRAINT "IntegrationConnection_defaultAssignedToId_organizationId_fkey"
  FOREIGN KEY ("defaultAssignedToId", "organizationId") REFERENCES "User"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IntegrationConnection"
  ADD CONSTRAINT "IntegrationConnection_defaultBranchId_organizationId_fkey"
  FOREIGN KEY ("defaultBranchId", "organizationId") REFERENCES "Branch"("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "IntegrationConnection" ENABLE ROW LEVEL SECURITY;
CREATE POLICY integration_connection_isolation ON "IntegrationConnection"
  USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());

CREATE TYPE "UserPermissionMode" AS ENUM ('INHERIT', 'CUSTOM');

ALTER TABLE "User"
ADD COLUMN "permissionMode" "UserPermissionMode" NOT NULL DEFAULT 'INHERIT';

CREATE TABLE "UserPermission" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "permissionId" TEXT NOT NULL,
  "grantedBy" TEXT NOT NULL,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserPermission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserPermission_userId_organizationId_fkey"
    FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UserPermission_grantedBy_organizationId_fkey"
    FOREIGN KEY ("grantedBy", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "UserPermission_userId_permissionId_key" ON "UserPermission"("userId", "permissionId");
CREATE INDEX "UserPermission_organizationId_userId_idx" ON "UserPermission"("organizationId", "userId");

ALTER TABLE "UserPermission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserPermission" FORCE ROW LEVEL SECURITY;
CREATE POLICY user_permission_isolation ON "UserPermission" FOR ALL
USING ("organizationId" = public.crm_current_organization_id())
WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "UserPermission" TO crm_app;

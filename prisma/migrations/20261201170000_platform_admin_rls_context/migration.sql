CREATE OR REPLACE FUNCTION public.crm_platform_admin_context_valid()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT current_setting('app.platform_admin', true) = 'true'
    AND EXISTS (
      SELECT 1
      FROM "PlatformAdmin" pa
      JOIN "PlatformSession" ps ON ps."platformAdminId" = pa.id
      WHERE pa.id = current_setting('app.platform_admin_id', true)
        AND pa.status = 'ACTIVE'
        AND ps."familyId" = current_setting('app.platform_session_id', true)
        AND ps."revokedAt" IS NULL
        AND ps."expiresAt" > now()
    )
$$;
CREATE TABLE IF NOT EXISTS "PlatformAuditLog" (
  "id" TEXT NOT NULL,
  "platformAdminId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "targetOrganizationId" TEXT,
  "metadata" JSONB,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformAuditLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformAuditLog_platformAdminId_fkey" FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PlatformAuditLog_platformAdminId_createdAt_idx" ON "PlatformAuditLog"("platformAdminId", "createdAt");

CREATE INDEX IF NOT EXISTS "PlatformAuditLog_action_createdAt_idx" ON "PlatformAuditLog"("action", "createdAt");

DROP POLICY IF EXISTS organization_isolation ON "Organization";

CREATE POLICY organization_isolation ON "Organization" USING (
  "id" = public.crm_current_organization_id()
  OR public.crm_platform_admin_context_valid()
) WITH CHECK (
  "id" = public.crm_current_organization_id()
  OR public.crm_platform_admin_context_valid()
);

DROP POLICY IF EXISTS user_isolation ON "User";

CREATE POLICY user_isolation ON "User" USING (
  "organizationId" = public.crm_current_organization_id()
  OR public.crm_platform_admin_context_valid()
) WITH CHECK (
  "organizationId" = public.crm_current_organization_id()
  OR public.crm_platform_admin_context_valid()
);

DROP POLICY IF EXISTS role_grant_isolation ON "RoleGrant";

CREATE POLICY role_grant_isolation ON "RoleGrant" USING (
  "organizationId" = public.crm_current_organization_id()
  OR public.crm_platform_admin_context_valid()
) WITH CHECK (
  "organizationId" = public.crm_current_organization_id()
  OR public.crm_platform_admin_context_valid()
);

ALTER TABLE
  "PlatformAuditLog" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_audit_log_isolation ON "PlatformAuditLog";

CREATE POLICY platform_audit_log_isolation ON "PlatformAuditLog" USING (
  public.crm_platform_admin_context_valid()
  AND "platformAdminId" = current_setting('app.platform_admin_id', true)
) WITH CHECK (
  public.crm_platform_admin_context_valid()
  AND "platformAdminId" = current_setting('app.platform_admin_id', true)
);
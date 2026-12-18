CREATE
OR REPLACE FUNCTION public.crm_current_organization_id() RETURNS text LANGUAGE sql STABLE AS $$
SELECT
    current_setting('app.organization_id', true) $$;

ALTER TABLE
    "Organization" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "User" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "RoleGrant" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "Team" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "Lead" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "Contact" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "Company" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "Deal" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "Task" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
    "AuditLog" ENABLE ROW LEVEL SECURITY;

CREATE POLICY organization_isolation ON "Organization" USING ("id" = public.crm_current_organization_id()) WITH CHECK ("id" = public.crm_current_organization_id());

CREATE POLICY user_isolation ON "User" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY role_grant_isolation ON "RoleGrant" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY team_isolation ON "Team" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY lead_isolation ON "Lead" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY contact_isolation ON "Contact" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY company_isolation ON "Company" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY deal_isolation ON "Deal" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY task_isolation ON "Task" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY audit_log_isolation ON "AuditLog" USING (
    "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
    "organizationId" = public.crm_current_organization_id()
);

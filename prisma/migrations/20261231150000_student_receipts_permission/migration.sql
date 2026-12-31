-- Student Receipts: the new consultancy:verify-receipts permission. No table, column or existing grant changes.
-- Only the Organization Admin of INTERNAL workspaces gets it, to give it to employees. Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
    SELECT gen_random_uuid()::text, o."id", 'CRM_ORGANIZATION_ADMIN', 'consultancy:verify-receipts', 'ALL'
    FROM "Organization" o
    WHERE o."id" = org_id AND o."workspaceType" = 'INTERNAL'
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
  END LOOP;
END $$;

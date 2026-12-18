INSERT INTO "RoleGrant" (id, "organizationId", role, permission, scope)
SELECT gen_random_uuid()::text, o.id, p.role::"Role", p.permission, p.scope::"GrantScope"
FROM "Organization" o
CROSS JOIN (VALUES
  ('CRM_ORGANIZATION_ADMIN', 'leads:import', 'ALL'),
  ('CRM_ORGANIZATION_ADMIN', 'leads:export', 'ALL'),
  ('SALES_MANAGER', 'leads:import', 'TEAM'),
  ('SALES_MANAGER', 'leads:export', 'TEAM')
) AS p(role, permission, scope)
ON CONFLICT ("organizationId", role, permission) DO NOTHING;

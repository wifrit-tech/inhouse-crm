INSERT INTO "RoleGrant" (id, "organizationId", role, permission, scope)
SELECT gen_random_uuid()::text, o.id, p.role::"Role", p.permission, p.scope::"GrantScope"
FROM "Organization" o
CROSS JOIN (VALUES
  ('CRM_ORGANIZATION_ADMIN', 'security:mfa', 'ALL'),
  ('CRM_ORGANIZATION_ADMIN', 'security:sessions', 'ALL'),
  ('SALES_MANAGER', 'security:mfa', 'NONE'),
  ('SALES_MANAGER', 'security:sessions', 'NONE'),
  ('SALES_REPRESENTATIVE', 'security:mfa', 'NONE'),
  ('SALES_REPRESENTATIVE', 'security:sessions', 'NONE'),
  ('CRM_ANALYST', 'security:mfa', 'NONE'),
  ('CRM_ANALYST', 'security:sessions', 'NONE'),
  ('SUPPORT_AGENT', 'security:mfa', 'NONE'),
  ('SUPPORT_AGENT', 'security:sessions', 'NONE')
) AS p(role, permission, scope)
ON CONFLICT ("organizationId", role, permission) DO NOTHING;

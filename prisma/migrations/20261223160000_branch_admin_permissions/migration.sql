INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
SELECT gen_random_uuid()::text, o."id", 'CRM_ORGANIZATION_ADMIN', permission, 'ALL'
FROM "Organization" o
CROSS JOIN (VALUES ('branches:read'), ('branches:manage')) AS branch_permissions(permission)
WHERE o."workspaceType" = 'INTERNAL'
ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;

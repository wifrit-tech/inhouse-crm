-- Ensure both grants exist and have the safe SELF scope for every Internal CRM.
INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
SELECT gen_random_uuid()::text, organization."id", 'ADMISSION', permission_row."permission", 'SELF'
FROM "Organization" AS organization
CROSS JOIN (VALUES ('applications:read'), ('colleges:read')) AS permission_row("permission")
WHERE organization."workspaceType" = 'INTERNAL'
ON CONFLICT ("organizationId", "role", "permission")
DO UPDATE SET "scope" = 'SELF';

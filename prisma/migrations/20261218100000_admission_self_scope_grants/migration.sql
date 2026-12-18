-- Restore the intended row scope for existing Internal CRM Admission roles.
-- Application assignment and college access remain enforced by application queries.
UPDATE "RoleGrant" AS grant_row
SET "scope" = 'SELF'
FROM "Organization" AS organization
WHERE grant_row."organizationId" = organization."id"
  AND organization."workspaceType" = 'INTERNAL'
  AND grant_row."role" = 'ADMISSION'
  AND grant_row."permission" IN ('applications:read', 'colleges:read');

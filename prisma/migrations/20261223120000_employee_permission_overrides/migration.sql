BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls))
     AND EXISTS (
       SELECT required.relname
       FROM unnest(ARRAY['User', 'RoleGrant', 'CustomRole', 'CustomRoleGrant', 'UserPermission']) AS required(relname)
       LEFT JOIN pg_class c ON c.relname = required.relname AND c.relnamespace = 'public'::regnamespace
       WHERE c.oid IS NULL OR pg_get_userbyid(c.relowner) <> current_user
     ) THEN
    RAISE EXCEPTION 'Employee permission migration cannot safely read every tenant under RLS';
  END IF;
END
$$;

-- The table owner bypasses RLS only within this transaction. FORCE is restored
-- before commit; if any statement fails, PostgreSQL rolls back this change too.
ALTER TABLE "UserPermission" NO FORCE ROW LEVEL SECURITY;

CREATE TEMP TABLE permission_migration_before ON COMMIT DROP AS
WITH permission_catalog AS (
  SELECT "permission" FROM "RoleGrant"
  UNION SELECT "permission" FROM "CustomRoleGrant"
  UNION SELECT "permissionId" FROM "UserPermission"
), baseline AS (
  SELECT u."id" AS "userId", p."permission",
    CASE WHEN cr."active" THEN COALESCE(cg."scope"::text, 'NONE')
         ELSE COALESCE(rg."scope"::text, 'NONE') END AS scope,
    u."permissionMode"::text AS mode,
    EXISTS (SELECT 1 FROM "UserPermission" up
      WHERE up."userId" = u."id" AND up."organizationId" = u."organizationId"
        AND up."permissionId" = p."permission") AS selected
  FROM "User" u
  CROSS JOIN permission_catalog p
  LEFT JOIN "CustomRole" cr ON cr."id" = u."customRoleId"
    AND cr."organizationId" = u."organizationId"
  LEFT JOIN "CustomRoleGrant" cg ON cg."customRoleId" = cr."id"
    AND cg."permission" = p."permission"
  LEFT JOIN "RoleGrant" rg ON rg."organizationId" = u."organizationId"
    AND rg."role" = u."role" AND rg."permission" = p."permission"
)
SELECT "userId", "permission",
  CASE WHEN "permission" = 'roles:manage'
         AND EXISTS (SELECT 1 FROM "User" u WHERE u."id" = baseline."userId"
           AND u."role" = 'CRM_ORGANIZATION_ADMIN') THEN 'ALL'
       WHEN mode = 'CUSTOM' AND NOT selected THEN 'NONE'
       ELSE scope END AS scope
FROM baseline;

CREATE TYPE "UserPermissionEffect" AS ENUM ('ALLOW', 'DENY');
ALTER TABLE "UserPermission"
  ADD COLUMN "effect" "UserPermissionEffect" NOT NULL DEFAULT 'ALLOW';

-- INHERIT rows were ignored before this migration and must not become overrides.
DELETE FROM "UserPermission" up
USING "User" u
WHERE u."id" = up."userId" AND u."organizationId" = up."organizationId"
  AND u."permissionMode" = 'INHERIT';

-- Add DENY only for effective role permissions omitted from the old CUSTOM list.
INSERT INTO "UserPermission"
  ("id", "organizationId", "userId", "permissionId", "grantedBy", "effect", "grantedAt")
SELECT gen_random_uuid()::text, u."organizationId", u."id", p."permission", u."id",
  'DENY'::"UserPermissionEffect", CURRENT_TIMESTAMP
FROM "User" u
CROSS JOIN (
  SELECT "permission" FROM "RoleGrant" WHERE "scope" <> 'NONE'
  UNION
  SELECT cg."permission" FROM "CustomRoleGrant" cg
  WHERE cg."scope" <> 'NONE'
) p
LEFT JOIN "CustomRole" cr ON cr."id" = u."customRoleId"
  AND cr."organizationId" = u."organizationId"
WHERE u."permissionMode" = 'CUSTOM'
  AND (CASE WHEN cr."active" THEN EXISTS (
      SELECT 1 FROM "CustomRoleGrant" cg
      WHERE cg."customRoleId" = cr."id" AND cg."permission" = p."permission"
        AND cg."scope" <> 'NONE'
    ) ELSE EXISTS (
      SELECT 1 FROM "RoleGrant" rg
      WHERE rg."organizationId" = u."organizationId" AND rg."role" = u."role"
        AND rg."permission" = p."permission" AND rg."scope" <> 'NONE'
    ) END)
  AND NOT EXISTS (
    SELECT 1 FROM "UserPermission" selected
    WHERE selected."organizationId" = u."organizationId"
      AND selected."userId" = u."id" AND selected."permissionId" = p."permission"
  );

-- Old selected rows are either redundant role permissions or inert selections
-- (missing/NONE role permission). Neither has an ALLOW effect today.
DELETE FROM "UserPermission" up
USING "User" u
WHERE u."id" = up."userId" AND u."organizationId" = up."organizationId"
  AND u."permissionMode" = 'CUSTOM' AND up."effect" = 'ALLOW';

UPDATE "User" SET "permissionMode" = 'INHERIT' WHERE "permissionMode" = 'CUSTOM';

DO $$
DECLARE mismatch_count bigint;
BEGIN
  WITH permission_catalog AS (
    SELECT "permission" FROM "RoleGrant"
    UNION SELECT "permission" FROM "CustomRoleGrant"
    UNION SELECT "permissionId" FROM "UserPermission"
    UNION SELECT "permission" FROM permission_migration_before
  ), after_state AS (
    SELECT u."id" AS "userId", p."permission",
      CASE WHEN p."permission" = 'roles:manage'
             AND u."role" = 'CRM_ORGANIZATION_ADMIN' THEN 'ALL'
           WHEN EXISTS (SELECT 1 FROM "UserPermission" up
             WHERE up."userId" = u."id" AND up."organizationId" = u."organizationId"
               AND up."permissionId" = p."permission" AND up."effect" = 'DENY') THEN 'NONE'
           WHEN cr."active" THEN COALESCE(cg."scope"::text, 'NONE')
           ELSE COALESCE(rg."scope"::text, 'NONE') END AS scope
    FROM "User" u CROSS JOIN permission_catalog p
    LEFT JOIN "CustomRole" cr ON cr."id" = u."customRoleId"
      AND cr."organizationId" = u."organizationId"
    LEFT JOIN "CustomRoleGrant" cg ON cg."customRoleId" = cr."id"
      AND cg."permission" = p."permission"
    LEFT JOIN "RoleGrant" rg ON rg."organizationId" = u."organizationId"
      AND rg."role" = u."role" AND rg."permission" = p."permission"
  )
  SELECT count(*) INTO mismatch_count
  FROM permission_migration_before b
  FULL JOIN after_state a USING ("userId", "permission")
  WHERE b.scope IS DISTINCT FROM a.scope;
  IF mismatch_count <> 0 THEN
    RAISE EXCEPTION 'Permission backfill would change % effective user permissions', mismatch_count;
  END IF;
END
$$;

ALTER TABLE "UserPermission" FORCE ROW LEVEL SECURITY;
COMMIT;

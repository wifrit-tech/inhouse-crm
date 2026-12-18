-- Static-review verification queries only. Run manually against the intended local database.
-- All statements are read-only. No credentials are needed in this file.

-- 1) Database identity (confirm this is the intended local dev database).
SELECT current_database() AS database_name, current_user AS role_name,
       inet_server_addr() AS server_address, inet_server_port() AS server_port;

-- 2) Tables and columns compared with Prisma's model list: catalog inventory.
SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;

SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- 3) PostgreSQL enums and labels.
SELECT n.nspname AS schema_name, t.typname AS enum_name, e.enumsortorder, e.enumlabel
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
ORDER BY t.typname, e.enumsortorder;

-- 4) Index inventory, including predicates for partial indexes.
SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- 5) RLS enabled/forced and policies per public table.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced,
       p.polname AS policy_name, p.polcmd AS command,
       pg_get_expr(p.polqual, p.polrelid) AS using_expression,
       pg_get_expr(p.polwithcheck, p.polrelid) AS check_expression
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_policy p ON p.polrelid = c.oid
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
ORDER BY c.relname, p.polname;

-- 6) Candidate organization-owned tables lacking an organizationId column or RLS.
-- Review exclusions: Organization itself is the tenant root; global lookup/auth
-- and platform tables may intentionally have no organizationId.
WITH tenant_candidates AS (
  SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
         c.relforcerowsecurity AS rls_forced,
         bool_or(a.attname = 'organizationId') AS has_organization_id
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity
)
SELECT * FROM tenant_candidates
WHERE table_name NOT IN ('Organization', '_prisma_migrations')
  AND (has_organization_id OR table_name IN (
    'User','Team','TeamMember','RoleGrant','CustomRole','Lead','Contact','Company',
    'Deal','Task','AuditLog','Branch','BranchUser','LeadSource','LeadCampaign',
    'LeadStatus','IntegrationAccount','IntegrationConnection','SalesPipeline',
    'AutomationRule','CallLog','CallRecording','IntegrationSyncLog','LeadImportJob',
    'Notification','WebhookEvent','LeadAssignmentCursor','YouTuber','LookupValue',
    'FieldBinding','Student','StudentDocument','Payment','College','CollegeApplication',
    'EmployeeCollegeAccess','EmployeeCollegeAccessHistory','CollegeApplicationHistory',
    'CollegeApplicationAssignmentHistory','DocumentMovement','Batch','BatchStudent'
  ))
ORDER BY table_name;

-- 7) Duplicate rows for foundation entities (normally primary/unique constraints
-- should make these return zero rows). Inspect duplicate relation counts by name.
SELECT 'Organization' AS entity, count(*) AS rows FROM "Organization"
UNION ALL SELECT 'User', count(*) FROM "User"
UNION ALL SELECT 'Branch', count(*) FROM "Branch"
UNION ALL SELECT 'State', count(*) FROM "State"
UNION ALL SELECT 'College', count(*) FROM "College";

-- Role and Permission are represented as PostgreSQL enum/custom-role grants in
-- this schema, not standalone tables. Inspect corresponding objects and duplicates.
SELECT typname AS role_enum FROM pg_type WHERE typname = 'Role';
SELECT "organizationId", role, permission, count(*)
FROM "RoleGrant" GROUP BY "organizationId", role, permission HAVING count(*) > 1;
SELECT "customRoleId", permission, count(*)
FROM "CustomRoleGrant" GROUP BY "customRoleId", permission HAVING count(*) > 1;

-- State is a global geography lookup and College is tenant-owned. Check duplicate
-- natural keys according to the local data conventions.
SELECT "countryId", code, count(*) FROM "State"
GROUP BY "countryId", code HAVING count(*) > 1;
SELECT "organizationId", name, count(*) FROM "College"
GROUP BY "organizationId", name HAVING count(*) > 1;

-- 8) Foreign key constraints and their validation state (tenant-consistency review).
SELECT conrelid::regclass AS table_name, conname, contype,
       convalidated, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
ORDER BY conrelid::regclass::text, conname;

-- 9) Applied migration status and ordering. Compare these rows with the local
-- prisma/migrations directory names; applied_at order can reveal drift.
SELECT migration_name, started_at, finished_at, rolled_back_at,
       applied_steps_count, logs
FROM "_prisma_migrations"
ORDER BY started_at, migration_name;

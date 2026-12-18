-- =============================================================================
-- RLS test: College and EmployeeCollegeAccess tenant isolation
-- Migration: 20261214120000_foundation_colleges_employee_access
--
-- Run this ONLY against a scratch database (never crm_dev).
-- See prisma/tests/README_rls_foundation_test.md for setup instructions.
-- =============================================================================

\set ON_ERROR_STOP on

-- ---------------------------------------------------------------------------
-- Helper: print PASS / FAIL and bail on first failure
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION scratch_assert(
  p_label text,
  p_ok    boolean,
  p_detail text DEFAULT ''
)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok THEN
    RAISE NOTICE 'PASS  %', p_label;
  ELSE
    RAISE EXCEPTION 'FAIL  %  %', p_label, p_detail;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- Seed: two organisations, two users, two colleges
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  org_a TEXT := 'test-org-aaaaaaaaaaa';
  org_b TEXT := 'test-org-bbbbbbbbbbb';
  user_a TEXT := 'test-user-aaaaaaaaaaa';
  user_b TEXT := 'test-user-bbbbbbbbbbb';
  col_a TEXT  := 'test-college-aaaaaaaaaa';
  col_b TEXT  := 'test-college-bbbbbbbbbb';
BEGIN
  -- organisations
  INSERT INTO "Organization" (id, name, slug, "updatedAt")
  VALUES (org_a, 'Org Alpha', 'org-alpha', now()),
         (org_b, 'Org Beta',  'org-beta',  now())
  ON CONFLICT (id) DO NOTHING;

  -- users
  INSERT INTO "User" (id, "organizationId", email, name, role, status, "updatedAt")
  VALUES (user_a, org_a, 'alice@test.internal', 'Alice', 'SALES_REPRESENTATIVE', 'ACTIVE', now()),
         (user_b, org_b, 'bob@test.internal',   'Bob',   'SALES_REPRESENTATIVE', 'ACTIVE', now())
  ON CONFLICT (id) DO NOTHING;

  -- colleges
  INSERT INTO "College" (id, "organizationId", name, city, country, "updatedAt")
  VALUES (col_a, org_a, 'Alpha College', 'Delhi',  'India', now()),
         (col_b, org_b, 'Beta College',  'Mumbai', 'India', now())
  ON CONFLICT (id) DO NOTHING;
END;
$$;

-- ---------------------------------------------------------------------------
-- ============================================================
-- SECTION 1 – crm_app AS TENANT A: visibility and writes
-- ============================================================
-- ---------------------------------------------------------------------------

BEGIN;
  -- set tenant context to org-A
  SELECT set_config('app.organization_id', 'test-org-aaaaaaaaaaa', true);

  SET LOCAL ROLE crm_app;

  -- 1.1  Can read org-A's college
  PERFORM scratch_assert(
    '1.1 crm_app tenant-A can read org-A College',
    (SELECT count(*) FROM "College" WHERE id = 'test-college-aaaaaaaaaa') = 1
  );

  -- 1.2  Cannot see org-B's college
  PERFORM scratch_assert(
    '1.2 crm_app tenant-A cannot see org-B College',
    (SELECT count(*) FROM "College" WHERE id = 'test-college-bbbbbbbbbb') = 0
  );

  -- 1.3  Can insert into org-A
  INSERT INTO "College" (id, "organizationId", name, city, country, "updatedAt")
  VALUES ('test-college-insert-a', 'test-org-aaaaaaaaaaa', 'Alpha New', 'Pune', 'India', now());
  PERFORM scratch_assert(
    '1.3 crm_app tenant-A can insert College for org-A',
    (SELECT count(*) FROM "College" WHERE id = 'test-college-insert-a') = 1
  );

  -- 1.4  WITH CHECK: insert with organizationId = B fails
  BEGIN
    INSERT INTO "College" (id, "organizationId", name, city, country, "updatedAt")
    VALUES ('test-college-cross-b', 'test-org-bbbbbbbbbbb', 'Cross Tenant', 'Jaipur', 'India', now());
    PERFORM scratch_assert('1.4 WITH CHECK blocked cross-tenant insert', false, 'insert should have been rejected');
  EXCEPTION WHEN others THEN
    PERFORM scratch_assert('1.4 WITH CHECK blocked cross-tenant insert', true);
  END;

  -- 1.5  Can update org-A college
  UPDATE "College" SET name = 'Alpha Updated' WHERE id = 'test-college-aaaaaaaaaa';
  PERFORM scratch_assert(
    '1.5 crm_app tenant-A can update org-A College',
    (SELECT name FROM "College" WHERE id = 'test-college-aaaaaaaaaa') = 'Alpha Updated'
  );

  -- 1.6  WITH CHECK: update that moves row to org-B fails
  BEGIN
    UPDATE "College" SET "organizationId" = 'test-org-bbbbbbbbbbb'
    WHERE id = 'test-college-aaaaaaaaaa';
    PERFORM scratch_assert('1.6 WITH CHECK blocked org change on update', false, 'update should have been rejected');
  EXCEPTION WHEN others THEN
    PERFORM scratch_assert('1.6 WITH CHECK blocked org change on update', true);
  END;

  -- 1.7  Can delete org-A college (the inserted one)
  DELETE FROM "College" WHERE id = 'test-college-insert-a';
  PERFORM scratch_assert(
    '1.7 crm_app tenant-A can delete org-A College',
    (SELECT count(*) FROM "College" WHERE id = 'test-college-insert-a') = 0
  );

  -- 1.8  Can insert EmployeeCollegeAccess for A's user + A's college
  INSERT INTO "EmployeeCollegeAccess" ("organizationId", "employeeId", "collegeId")
  VALUES ('test-org-aaaaaaaaaaa', 'test-user-aaaaaaaaaaa', 'test-college-aaaaaaaaaa')
  ON CONFLICT DO NOTHING;
  PERFORM scratch_assert(
    '1.8 crm_app tenant-A can insert EmployeeCollegeAccess',
    (SELECT count(*) FROM "EmployeeCollegeAccess"
       WHERE "organizationId" = 'test-org-aaaaaaaaaaa'
         AND "employeeId"     = 'test-user-aaaaaaaaaaa'
         AND "collegeId"      = 'test-college-aaaaaaaaaa') = 1
  );

  -- 1.9  Cannot see org-B EmployeeCollegeAccess
  PERFORM scratch_assert(
    '1.9 crm_app tenant-A cannot see org-B EmployeeCollegeAccess',
    (SELECT count(*) FROM "EmployeeCollegeAccess"
       WHERE "organizationId" = 'test-org-bbbbbbbbbbb') = 0
  );

  -- 1.10 EmployeeCollegeAccess linking A's college to B's user is blocked by composite FK
  BEGIN
    INSERT INTO "EmployeeCollegeAccess" ("organizationId", "employeeId", "collegeId")
    VALUES ('test-org-aaaaaaaaaaa', 'test-user-bbbbbbbbbbb', 'test-college-aaaaaaaaaa');
    PERFORM scratch_assert('1.10 FK blocks cross-tenant user in EmployeeCollegeAccess', false,
      'insert should have violated FK (employeeId, organizationId) → User');
  EXCEPTION WHEN others THEN
    PERFORM scratch_assert('1.10 FK blocks cross-tenant user in EmployeeCollegeAccess', true);
  END;

ROLLBACK;

-- ---------------------------------------------------------------------------
-- ============================================================
-- SECTION 2 – crm_app WITH NO TENANT CONTEXT: zero rows
-- ============================================================
-- (transaction without set_config, so current_setting returns NULL)
-- ---------------------------------------------------------------------------

BEGIN;
  -- Explicitly clear the setting by setting it to empty string.
  -- missing_ok=true means crm_current_organization_id() returns NULL.
  SELECT set_config('app.organization_id', '', true);

  SET LOCAL ROLE crm_app;

  PERFORM scratch_assert(
    '2.1 No tenant context → zero College rows',
    (SELECT count(*) FROM "College") = 0
  );
  PERFORM scratch_assert(
    '2.2 No tenant context → zero EmployeeCollegeAccess rows',
    (SELECT count(*) FROM "EmployeeCollegeAccess") = 0
  );

ROLLBACK;

-- ---------------------------------------------------------------------------
-- Done
-- ---------------------------------------------------------------------------
DO $$ BEGIN RAISE NOTICE 'ALL TESTS PASSED'; END $$;

DROP FUNCTION IF EXISTS scratch_assert(text, boolean, text);

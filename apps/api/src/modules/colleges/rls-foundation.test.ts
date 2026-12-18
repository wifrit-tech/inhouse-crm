/**
 * RLS unit-level tests for College and EmployeeCollegeAccess.
 * Migration: 20261214120000_foundation_colleges_employee_access
 *
 * These tests use Node's built-in test runner (node:test) and do NOT touch
 * a real database.  They verify that:
 *   - applyOrganizationScope correctly scopes College and EmployeeCollegeAccess
 *     for all relevant Prisma operations (create / findMany / update / delete).
 *   - Cross-tenant organizationId is stripped from data on create and update.
 *   - Both models are registered in TENANT_SCOPED_MODELS.
 *
 * To run against a real scratch database, use the SQL test:
 *   prisma/tests/rls_foundation_test.sql
 */

import assert from "node:assert/strict";
import test from "node:test";
import { applyOrganizationScope } from "../../lib/tenant-scope.js";
import { TENANT_SCOPED_MODELS } from "../../lib/tenant-scope.js";

const ORG_A = "test-org-aaaaaaaaaaa";
const ORG_B = "test-org-bbbbbbbbbbb";
const scopedObject = (value: unknown) => value as Record<string, unknown>;

// ── College ─────────────────────────────────────────────────────────────────

test("College is registered as a tenant-scoped model", () => {
  assert.ok(
    TENANT_SCOPED_MODELS.has("College"),
    "College must be in TENANT_SCOPED_MODELS",
  );
});

test("College create: organizationId is overwritten with context tenant", () => {
  const result = applyOrganizationScope(
    "create",
    { data: { name: "Test College", organizationId: ORG_B }, __model: "College" },
    ORG_A,
  );
  assert.equal(scopedObject(result.data).organizationId, ORG_A);
});

test("College findMany: organizationId filter is injected", () => {
  const result = applyOrganizationScope(
    "findMany",
    { where: { isActive: true }, __model: "College" },
    ORG_A,
  );
  assert.equal(scopedObject(result.where).organizationId, ORG_A);
});

test("College update: organizationId is pinned in where and stripped from data", () => {
  const result = applyOrganizationScope(
    "update",
    {
      where: { id: "col-1" },
      data:  { name: "Renamed", organizationId: ORG_B },
      __model: "College",
    },
    ORG_A,
  );
  assert.equal(scopedObject(result.where).organizationId, ORG_A, "where must be pinned to context org");
  assert.equal(scopedObject(result.data).organizationId, undefined, "organizationId must be stripped from data");
});

test("College delete is pinned to the authenticated organization", () => {
  const result = applyOrganizationScope(
    "delete",
    { where: { id: "col-1", organizationId: ORG_B }, __model: "College" },
    ORG_A,
  );
  assert.equal(scopedObject(result.where).organizationId, ORG_A);
});

// ── EmployeeCollegeAccess ────────────────────────────────────────────────────

test("EmployeeCollegeAccess is registered as a tenant-scoped model", () => {
  assert.ok(
    TENANT_SCOPED_MODELS.has("EmployeeCollegeAccess"),
    "EmployeeCollegeAccess must be in TENANT_SCOPED_MODELS",
  );
});

test("EmployeeCollegeAccess create: organizationId is overwritten with context tenant", () => {
  const result = applyOrganizationScope(
    "create",
    {
      data: {
        organizationId: ORG_B,
        employeeId: "user-1",
        collegeId: "col-1",
      },
      __model: "EmployeeCollegeAccess",
    },
    ORG_A,
  );
  assert.equal(scopedObject(result.data).organizationId, ORG_A);
});

test("EmployeeCollegeAccess findMany: organizationId filter is injected", () => {
  const result = applyOrganizationScope(
    "findMany",
    { where: { collegeId: "col-1" }, __model: "EmployeeCollegeAccess" },
    ORG_A,
  );
  assert.equal(scopedObject(result.where).organizationId, ORG_A);
});

test("EmployeeCollegeAccess update and delete cannot target a different organization", () => {
  const update = applyOrganizationScope(
    "update",
    {
      where: { organizationId: ORG_B, employeeId: "user-1", collegeId: "col-1" },
      data: { organizationId: ORG_B },
      __model: "EmployeeCollegeAccess",
    },
    ORG_A,
  );
  const deletion = applyOrganizationScope(
    "delete",
    {
      where: { organizationId: ORG_B, employeeId: "user-1", collegeId: "col-1" },
      __model: "EmployeeCollegeAccess",
    },
    ORG_A,
  );
  assert.equal(scopedObject(update.where).organizationId, ORG_A);
  assert.equal(scopedObject(update.data).organizationId, undefined);
  assert.equal(scopedObject(deletion.where).organizationId, ORG_A);
});

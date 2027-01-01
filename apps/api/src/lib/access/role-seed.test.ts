import assert from "node:assert/strict";
import test from "node:test";
import { BATCH_ACTION_PERMISSIONS, CONFIGURATION_PERMISSIONS, CONSULTANCY_PERMISSIONS, CRM_PERMISSIONS, CRM_ROLES } from "@crm/shared";
import { grants, seedOrganizationRoles } from "./role-seed.js";
import { isPermissionEnabledForWorkspace } from "./permission-modules.js";

test("SAAS seeding preserves CRM permissions and excludes Study Abroad permissions", async () => {
  const rows: Array<{ role: string; permission: string; scope: string }> = [];
  const db = {
    roleGrant: {
      createMany: async ({ data }: { data: typeof rows }) => rows.push(...data),
    },
  } as unknown as Parameters<typeof seedOrganizationRoles>[0];

  await seedOrganizationRoles(db, "org-saas", "SAAS");
  const saasPermissions = CRM_PERMISSIONS.filter((permission) => isPermissionEnabledForWorkspace("SAAS", permission));
  assert.equal(rows.length, CRM_ROLES.length * saasPermissions.length);
  for (const role of CRM_ROLES) {
    const roleRows = rows.filter((row) => row.role === role);
    assert.deepEqual(
      roleRows.map((row) => row.permission).sort(),
      [...saasPermissions].sort(),
    );
    for (const row of roleRows)
      assert.equal(row.scope, grants[role][row.permission] ?? "NONE");
  }
});

test("INTERNAL role seeding grants college access only to organization admins by default", async () => {
  const rows: Array<{ role: string; permission: string; scope: string }> = [];
  const db = {
    roleGrant: {
      createMany: async ({ data }: { data: typeof rows }) => { rows.push(...data); },
    },
  } as unknown as Parameters<typeof seedOrganizationRoles>[0];
  await seedOrganizationRoles(db, "internal-org", "INTERNAL");
  for (const permission of ["colleges:read", "colleges:manage"]) {
    assert.equal(rows.find((row) => row.role === "CRM_ORGANIZATION_ADMIN" && row.permission === permission)?.scope, "ALL");
    assert.equal(rows.find((row) => row.role === "SALES_MANAGER" && row.permission === permission)?.scope, "NONE");
    assert.equal(rows.find((row) => row.role === "SALES_REPRESENTATIVE" && row.permission === permission)?.scope, "NONE");
  }
});

test("Clash Leads is seeded for the INTERNAL organization admin only", async () => {
  const rows: Array<{ role: string; permission: string; scope: string }> = [];
  const db = { roleGrant: { createMany: async ({ data }: { data: typeof rows }) => rows.push(...data) } } as never;
  await seedOrganizationRoles(db, "org-saas", "SAAS");
  assert.equal(rows.some((row) => row.permission === "leads:clash-view"), false);
  await seedOrganizationRoles(db, "internal-org", "INTERNAL");
  const clashRows = rows.filter((row) => row.permission === "leads:clash-view");
  assert.deepEqual(
    clashRows.filter((row) => row.scope !== "NONE"),
    [{ ...clashRows.find((row) => row.role === "CRM_ORGANIZATION_ADMIN"), scope: "ALL" }],
  );
});

test("batch, consultancy and configuration permissions are seeded for the organization admin only, so nobody else gets the modules automatically", async () => {
  const rows: Array<{ role: string; permission: string; scope: string }> = [];
  const db = { roleGrant: { createMany: async ({ data }: { data: typeof rows }) => rows.push(...data) } } as never;
  await seedOrganizationRoles(db, "internal-org", "INTERNAL");
  for (const permission of ["batches:read", ...BATCH_ACTION_PERMISSIONS, ...CONSULTANCY_PERMISSIONS, ...CONFIGURATION_PERMISSIONS])
    assert.deepEqual(
      rows.filter((row) => row.permission === permission && row.scope !== "NONE").map(({ role, scope }) => [role, scope]),
      [["CRM_ORGANIZATION_ADMIN", "ALL"]],
      permission,
    );
});

test("INTERNAL admission and account roles receive only their approved workflow permissions", async () => {
  const rows: Array<{ role: string; permission: string; scope: string }> = [];
  const db = { roleGrant: { createMany: async ({ data }: { data: typeof rows }) => rows.push(...data) } } as never;
  await seedOrganizationRoles(db, "internal-org", "INTERNAL");
  const scope = (role: string, permission: string) => rows.find((row) => row.role === role && row.permission === permission)?.scope;
  assert.equal(scope("ADMISSION", "applications:read"), "SELF");
  assert.equal(scope("ADMISSION", "applications:manage"), "SELF");
  assert.equal(scope("ADMISSION", "colleges:read"), "SELF");
  assert.equal(scope("ADMISSION", "colleges:manage"), "NONE");
  assert.equal(scope("ADMISSION", "payments:write"), "NONE");
  assert.equal(scope("ACCOUNTS", "payments:write"), "ALL");
  assert.equal(scope("ACCOUNTS", "applications:read"), "NONE");
  assert.equal(scope("ACCOUNTS", "applications:manage"), "NONE");
  assert.equal(scope("CRM_ORGANIZATION_ADMIN", "applications:manage"), "ALL");
  assert.equal(scope("ADMISSION", "agents:manage"), "NONE");
  assert.equal(scope("CRM_ORGANIZATION_ADMIN", "agents:manage"), "NONE");
});

test("lookup read is available to all built-in roles and manage only to organization admins", async () => {
  const rows: Array<{ role: string; permission: string; scope: string }> = [];
  const db = {
    roleGrant: {
      createMany: async ({ data }: { data: typeof rows }) => { rows.push(...data); },
    },
  } as unknown as Parameters<typeof seedOrganizationRoles>[0];
  for (const workspace of ["SAAS", "INTERNAL"] as const) {
    rows.length = 0;
    await seedOrganizationRoles(db, `org-${workspace}`, workspace);
    for (const role of CRM_ROLES)
      assert.equal(rows.find((row) => row.role === role && row.permission === "lookups:read")?.scope, "ALL");
    assert.equal(rows.find((row) => row.role === "CRM_ORGANIZATION_ADMIN" && row.permission === "lookups:manage")?.scope, "ALL");
    for (const role of CRM_ROLES.filter((role) => role !== "CRM_ORGANIZATION_ADMIN"))
      assert.equal(rows.find((row) => row.role === role && row.permission === "lookups:manage")?.scope, "NONE");
  }
});

test("lead import/export permissions are seeded with the intended scopes", async () => {
  const rows: Array<{ organizationId: string; role: string; permission: string; scope: string }> = [];
  let createManyCalls = 0;
  let skipDuplicates = false;
  const db = {
    roleGrant: {
      createMany: async ({
        data,
        skipDuplicates: skip,
      }: {
        data: Array<{ organizationId: string; role: string; permission: string; scope: string }>;
        skipDuplicates: boolean;
      }) => {
        createManyCalls += 1;
        skipDuplicates = skip;
        rows.push(...data);
      },
    },
  } as never;

  await seedOrganizationRoles(db, "org-a", "SAAS");
  assert.equal(createManyCalls, 1);
  assert.equal(skipDuplicates, true);
  assert.ok(rows.every((row) => row.organizationId === "org-a"));
  assert.equal(rows.find((row) => row.role === "CRM_ORGANIZATION_ADMIN" && row.permission === "leads:import")?.scope, "ALL");
  assert.equal(rows.find((row) => row.role === "CRM_ORGANIZATION_ADMIN" && row.permission === "leads:export")?.scope, "ALL");
  assert.equal(rows.find((row) => row.role === "SALES_MANAGER" && row.permission === "leads:import")?.scope, "TEAM");
  assert.equal(rows.find((row) => row.role === "SALES_MANAGER" && row.permission === "leads:export")?.scope, "TEAM");
  assert.equal(rows.find((row) => row.role === "SALES_REPRESENTATIVE" && row.permission === "leads:import")?.scope, "NONE");
});

test("security permissions are available to organization admins and denied by default to other built-in roles", async () => {
  const rows: Array<{ role: string; permission: string; scope: string }> = [];
  let skipDuplicates = false;
  const db = {
    roleGrant: {
      createMany: async ({
        data,
        skipDuplicates: skip,
      }: {
        data: Array<{ role: string; permission: string; scope: string }>;
        skipDuplicates: boolean;
      }) => {
        skipDuplicates = skip;
        rows.push(...data);
      },
    },
  } as unknown as Parameters<typeof seedOrganizationRoles>[0];
  await seedOrganizationRoles(db, "org-a", "SAAS");
  assert.equal(skipDuplicates, true);
  assert.equal(rows.find((row) => row.role === "CRM_ORGANIZATION_ADMIN" && row.permission === "security:mfa")?.scope, "ALL");
  assert.equal(rows.find((row) => row.role === "CRM_ORGANIZATION_ADMIN" && row.permission === "security:sessions")?.scope, "ALL");
  assert.equal(rows.find((row) => row.role === "SALES_REPRESENTATIVE" && row.permission === "security:sessions")?.scope, "NONE");
});

import assert from "node:assert/strict";
import test from "node:test";
import { resolveEffectivePermissions, resolvePermissionScope } from "./effective-permissions.js";

const catalog = ["payments:receipts:read", "payments:verify", "payments:write"];
const accounts = catalog.map((permission) => ({ permission, scope: "ALL" as const }));

test("Mode A inherits department grants and applies explicit deny and grant overrides", () => {
  const result = resolveEffectivePermissions({
    catalog,
    mode: "DEPARTMENT_DEFAULTS",
    departmentGrants: accounts,
    overrides: [
      { permission: "payments:verify", effect: "DENY" },
      { permission: "payments:write", effect: "GRANT", scope: "SELF" },
    ],
  });
  assert.deepEqual(result.map(({ scope }) => scope), ["ALL", "NONE", "SELF"]);
  assert.equal(result[1]?.source, "OVERRIDE");
  assert.equal(result[1]?.customized, true);
});

test("Mode B grants only explicitly selected permissions", () => {
  const result = resolveEffectivePermissions({
    catalog,
    mode: "ONLY_SELECTED",
    departmentGrants: accounts,
    overrides: [{ permission: "payments:receipts:read", effect: "GRANT" }],
  });
  assert.deepEqual(result.map(({ scope }) => scope), ["ALL", "NONE", "NONE"]);
});

test("Mode B does not inherit department permissions added later", () => {
  const laterCatalog = [...catalog, "payments:refund"];
  const laterDepartmentGrants = [...accounts, { permission: "payments:refund", scope: "ALL" as const }];
  const result = resolveEffectivePermissions({
    catalog: laterCatalog,
    mode: "ONLY_SELECTED",
    departmentGrants: laterDepartmentGrants,
    overrides: [{ permission: "payments:receipts:read", effect: "GRANT" }],
  });
  assert.equal(result.find(({ permission }) => permission === "payments:refund")?.scope, "NONE");
});

test("an active custom role is the baseline instead of department grants", () => {
  assert.equal(resolvePermissionScope({
    permission: "payments:verify",
    departmentGrant: { permission: "payments:verify", scope: "ALL" },
    customRoleActive: true,
  }), "NONE");
  assert.equal(resolvePermissionScope({
    permission: "payments:verify",
    departmentGrant: { permission: "payments:verify", scope: "ALL" },
    customRoleActive: true,
    customRoleGrant: { permission: "payments:verify", scope: "SELF" },
  }), "SELF");
});

test("permission NONE and explicit DENY resolve to denial", () => {
  assert.equal(resolvePermissionScope({ permission: "payments:verify" }), "NONE");
  assert.equal(resolvePermissionScope({
    permission: "payments:verify",
    departmentGrant: { permission: "payments:verify", scope: "ALL" },
    override: { permission: "payments:verify", effect: "DENY" },
  }), "NONE");
});

test("ALLOW grants ALL even when the role has no grant", () => {
  assert.equal(resolvePermissionScope({
    permission: "payments:verify",
    override: { permission: "payments:verify", effect: "ALLOW" },
  }), "ALL");
});

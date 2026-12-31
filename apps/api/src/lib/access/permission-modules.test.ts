import assert from "node:assert/strict";
import test from "node:test";
import { BATCH_ACTION_PERMISSIONS, CONSULTANCY_PERMISSIONS, CRM_PERMISSIONS } from "@crm/shared";
import {
  assertPermissionsEnabledForWorkspace,
  filterPermissionsForWorkspace,
  isPermissionEnabledForWorkspace,
  PermissionModuleError,
  runWithEnabledPermissions,
  withoutRetiredPermissions,
} from "./permission-modules.js";

const testPermissionModules = {
  "study_abroad:test": "study_abroad",
} as const;

test("CRM permissions remain available to SAAS workspaces", () => {
  assert.equal(
    CRM_PERMISSIONS.filter((permission) => isPermissionEnabledForWorkspace("SAAS", permission)).length > 0,
    true,
  );
  const grants = CRM_PERMISSIONS.filter((permission) => isPermissionEnabledForWorkspace("SAAS", permission)).map((permission) => ({
    permission,
    scope: "TEAM",
  }));
  assert.deepEqual(filterPermissionsForWorkspace("SAAS", grants), grants);
  assert.equal(isPermissionEnabledForWorkspace("SAAS", "agents:manage"), false);
});

test("Agent management permission is available only to INTERNAL workspaces", () => {
  assert.equal(isPermissionEnabledForWorkspace("INTERNAL", "agents:manage"), true);
  assert.equal(isPermissionEnabledForWorkspace("SAAS", "agents:manage"), false);
});

test("Clash Leads permission is available only to INTERNAL workspaces", () => {
  assert.equal(isPermissionEnabledForWorkspace("INTERNAL", "leads:clash-view"), true);
  assert.equal(isPermissionEnabledForWorkspace("SAAS", "leads:clash-view"), false);
  assert.throws(
    () => assertPermissionsEnabledForWorkspace("SAAS", ["leads:clash-view"]),
    PermissionModuleError,
  );
});

test("Documents export permission is available only to INTERNAL workspaces", () => {
  assert.equal(CRM_PERMISSIONS.includes("documents:export"), true);
  assert.equal(isPermissionEnabledForWorkspace("INTERNAL", "documents:export"), true);
  assert.equal(isPermissionEnabledForWorkspace("SAAS", "documents:export"), false);
});

test("Admission Cell permission is available only to INTERNAL workspaces", () => {
  assert.equal(CRM_PERMISSIONS.includes("admission-cell:read"), true);
  assert.equal(isPermissionEnabledForWorkspace("INTERNAL", "admission-cell:read"), true);
  assert.equal(isPermissionEnabledForWorkspace("SAAS", "admission-cell:read"), false);
});

test("Batch actions are available only to INTERNAL workspaces", () => {
  assert.equal(BATCH_ACTION_PERMISSIONS.length, 7);
  for (const permission of BATCH_ACTION_PERMISSIONS) {
    assert.equal(CRM_PERMISSIONS.includes(permission), true, permission);
    assert.equal(isPermissionEnabledForWorkspace("INTERNAL", permission), true, permission);
    assert.equal(isPermissionEnabledForWorkspace("SAAS", permission), false, permission);
  }
});

test("Consultancy permissions are available only to INTERNAL workspaces", () => {
  assert.equal(CONSULTANCY_PERMISSIONS.length, 11);
  for (const permission of CONSULTANCY_PERMISSIONS) {
    assert.equal(CRM_PERMISSIONS.includes(permission), true, permission);
    assert.equal(isPermissionEnabledForWorkspace("INTERNAL", permission), true, permission);
    assert.equal(isPermissionEnabledForWorkspace("SAAS", permission), false, permission);
  }
});

test("college permissions are available only to INTERNAL workspaces", () => {
  for (const permission of ["colleges:read", "colleges:manage"]) {
    assert.equal(isPermissionEnabledForWorkspace("INTERNAL", permission), true);
    assert.equal(isPermissionEnabledForWorkspace("SAAS", permission), false);
  }
  let writes = 0;
  assert.throws(
    () => runWithEnabledPermissions("SAAS", ["colleges:manage"], () => writes++),
    PermissionModuleError,
  );
  assert.equal(writes, 0);
  assert.equal(runWithEnabledPermissions("INTERNAL", ["colleges:read"], () => true), true);
});

test("test-only Study Abroad permission is enabled only for INTERNAL", () => {
  assert.equal(
    isPermissionEnabledForWorkspace(
      "INTERNAL",
      "study_abroad:test",
      testPermissionModules,
    ),
    true,
  );
  assert.equal(
    isPermissionEnabledForWorkspace(
      "SAAS",
      "study_abroad:test",
      testPermissionModules,
    ),
    false,
  );
  const storedInternalGrant = [{
    permission: "study_abroad:test",
    scope: "ALL",
  }];
  assert.deepEqual(
    filterPermissionsForWorkspace(
      "INTERNAL",
      storedInternalGrant,
      testPermissionModules,
    ),
    storedInternalGrant,
  );
  assert.deepEqual(
    filterPermissionsForWorkspace(
      "SAAS",
      storedInternalGrant,
      testPermissionModules,
    ),
    [],
  );
  assert.equal(
    isPermissionEnabledForWorkspace(
      "UNKNOWN",
      "leads:read",
    ),
    false,
  );
});

test("rejected requested grants run no persistence operation", () => {
  let writes = 0;
  assert.throws(
    () =>
      runWithEnabledPermissions(
        "SAAS",
        ["leads:read", "study_abroad:test"],
        () => {
          writes += 1;
        },
        { ...testPermissionModules, "leads:read": "crm" },
      ),
    PermissionModuleError,
  );
  assert.equal(writes, 0);
});

test("assignment validation checks every grant and rejects disabled or unknown permissions", () => {
  assert.throws(
    () =>
      assertPermissionsEnabledForWorkspace(
        "SAAS",
        ["leads:read", "study_abroad:test", "unknown:permission"],
        { ...testPermissionModules, "leads:read": "crm" },
      ),
    (error: unknown) =>
      error instanceof PermissionModuleError &&
      error.permissions.includes("study_abroad:test") &&
      error.permissions.includes("unknown:permission"),
  );
});

test("a role that still holds a retired permission can be assigned, and the permission allows nothing", () => {
  const retired = "student:updates:read";
  assert.equal((CRM_PERMISSIONS as readonly string[]).includes(retired), false);
  assert.equal(isPermissionEnabledForWorkspace("INTERNAL", retired), false);
  assert.throws(() => assertPermissionsEnabledForWorkspace("INTERNAL", ["leads:read", retired]), PermissionModuleError);
  const kept = withoutRetiredPermissions(["leads:read", retired, "unknown:permission"]);
  assert.deepEqual(kept, ["leads:read", "unknown:permission"]);
  assert.throws(() => assertPermissionsEnabledForWorkspace("INTERNAL", kept), PermissionModuleError);
});

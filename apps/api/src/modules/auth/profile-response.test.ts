import assert from "node:assert/strict";
import test from "node:test";
import { addWorkspaceType } from "./profile-response.js";

test("adding SAAS workspace type preserves the existing profile and permissions", () => {
  const permissions = {
    "leads:read": "ALL",
    "reports:read": "TEAM",
    "colleges:read": "NONE",
  };
  const before = {
    user: { id: "user-a", role: "CRM_ORGANIZATION_ADMIN" },
    permissions,
    message: "Account profile and permissions retrieved successfully.",
  };
  const after = addWorkspaceType(before, "SAAS");

  assert.deepEqual(after, { ...before, workspaceType: "SAAS" });
  assert.equal(after.permissions, permissions);
  assert.deepEqual(Object.keys(after), [...Object.keys(before), "workspaceType"]);
});

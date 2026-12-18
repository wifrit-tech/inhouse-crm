import assert from "node:assert/strict";
import test from "node:test";
import { workspaceTypeAuditMetadata } from "./service.js";

test("workspace type audit metadata records the prior and new value", () => {
  assert.deepEqual(workspaceTypeAuditMetadata("SAAS", "INTERNAL"), {
    workspaceTypeChange: { oldType: "SAAS", newType: "INTERNAL" },
  });
});

test("workspace type provisioning audit records the SAAS default without promoting an organization", () => {
  assert.deepEqual(workspaceTypeAuditMetadata(null, "SAAS"), {
    workspaceTypeChange: { oldType: null, newType: "SAAS" },
  });
});

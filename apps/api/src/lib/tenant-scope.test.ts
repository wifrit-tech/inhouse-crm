import assert from "node:assert/strict";
import test from "node:test";
import { applyOrganizationScope } from "./tenant-scope.js";
import { ORGANIZATION_SCOPED_MODELS } from "@crm/shared";
import { RELATION_SCOPED_MODELS, TENANT_SCOPED_MODELS } from "./tenant-scope.js";
test("tenant scoping overwrites caller organization on create", () => {
  assert.deepEqual(applyOrganizationScope("create", { data: { name: "Lead", organizationId: "other" } }, "org-1"), { data: { name: "Lead", organizationId: "org-1" } });
});
test("tenant scoping adds organization to reads and keeps existing filters", () => {
  assert.deepEqual(applyOrganizationScope("findMany", { where: { ownerId: "user-1" } }, "org-1"), { where: { ownerId: "user-1", organizationId: "org-1" } });
});
test("tenant scoped updates cannot transfer a record to another organization", () => {
  assert.deepEqual(applyOrganizationScope("update", { where: { id: "lead-1" }, data: { name: "Updated", organizationId: "other" } }, "org-1"), { where: { id: "lead-1", organizationId: "org-1" }, data: { name: "Updated" } });
});
test("upsert create is bound to context and update cannot change organization", () => {
  assert.deepEqual(applyOrganizationScope("upsert", { where: { id: "lead-1" }, create: { name: "Lead", organizationId: "other" }, update: { name: "Renamed", organizationId: "other" } }, "org-1"), { where: { id: "lead-1", organizationId: "org-1" }, create: { name: "Lead", organizationId: "org-1" }, update: { name: "Renamed" } });
});
test("every organization-scoped model is registered for tenant query enforcement", () => {
  for (const model of ORGANIZATION_SCOPED_MODELS)
    assert.ok(TENANT_SCOPED_MODELS.has(model), `${model} is missing from tenant scope registry`);
});
test("lookup values are isolated by the active organization on reads and writes", () => {
  assert.deepEqual(
    applyOrganizationScope("findMany", { where: { category: "DOC_TYPE" }, __model: "LookupValue" }, "org-a"),
    { where: { category: "DOC_TYPE", organizationId: "org-a" } },
  );
  assert.deepEqual(
    applyOrganizationScope("create", { data: { organizationId: "org-b", code: "PASSPORT" }, __model: "LookupValue" }, "org-a"),
    { data: { organizationId: "org-a", code: "PASSPORT" } },
  );
  assert.deepEqual(
    applyOrganizationScope("update", { where: { id: "lookup-b" }, data: { label: "Changed" }, __model: "LookupValue" }, "org-a"),
    { where: { id: "lookup-b", organizationId: "org-a" }, data: { label: "Changed" } },
  );
});
test("new tenant records cannot accept another organization on create", () => {
  for (const model of ["Branch", "CallLog", "Notification", "IntegrationConnection", "MetaWebhookEvent"])
    assert.deepEqual(
      applyOrganizationScope("create", { data: { organizationId: "other" }, __model: model }, "org-1"),
      { data: { organizationId: "org-1" } },
    );
});
test("team memberships are scoped as direct tenant records", () => {
  assert.equal(RELATION_SCOPED_MODELS.has("TeamMember"), false);
  assert.deepEqual(
    applyOrganizationScope("create", { data: { teamId: "team-1", userId: "user-1" }, __model: "TeamMember" }, "org-1"),
    { data: { teamId: "team-1", userId: "user-1", organizationId: "org-1" } },
  );
  assert.deepEqual(
    applyOrganizationScope("findMany", { where: { teamId: "team-1" }, __model: "TeamMember" }, "org-1"),
    { where: { teamId: "team-1", organizationId: "org-1" } },
  );
});
test("lead import rows use the parent job's organization RLS policy", () => {
  assert.equal(RELATION_SCOPED_MODELS.has("LeadImportRow"), true);
  assert.deepEqual(
    applyOrganizationScope("findMany", { where: { jobId: "job-1" }, __model: "LeadImportRow" }, "org-1"),
    { where: { jobId: "job-1" } },
  );
  assert.deepEqual(
    applyOrganizationScope("create", { data: { jobId: "job-1", rowNumber: 2 }, __model: "LeadImportRow" }, "org-1"),
    { data: { jobId: "job-1", rowNumber: 2 } },
  );
});

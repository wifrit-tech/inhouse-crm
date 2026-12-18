import assert from "node:assert/strict";
import test from "node:test";
import { agentCollegeReferenceWhere, agentCreateSchema, agentListQuerySchema, agentUpdateSchema, assertAgentCollegeInOrganization, buildAgentWhere, writeAgentAudit } from "./service.js";
import { assertAgentMutationRole } from "./routes.js";
import { ApiError } from "../../lib/errors.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { requireAgentStudentManageAccess, requireAgentStudentStatusAccess } from "./student-service.js";

test("Agent validation trims required fields and accepts optional references", () => {
  const parsed = agentCreateSchema.parse({ name: "  Agent A ", company: " Co ", handledBy: " Source ", countryId: null });
  assert.equal(parsed.name, "Agent A");
  assert.equal(parsed.company, "Co");
  assert.equal(parsed.handledBy, "Source");
  assert.equal(parsed.countryId, null);
});

test("Agent validation rejects blank required fields and handledBy beyond maximum", () => {
  assert.equal(agentCreateSchema.safeParse({ name: " ", company: "Co", handledBy: "Source" }).success, false);
  assert.equal(agentCreateSchema.safeParse({ name: "Name", company: "Co", handledBy: "x".repeat(161) }).success, false);
  assert.equal(agentCreateSchema.safeParse({ name: "x".repeat(161), company: "Co", handledBy: "Source" }).success, false);
});

test("Agent update must contain fields and filters parse status and pagination", () => {
  assert.equal(agentUpdateSchema.safeParse({}).success, false);
  assert.deepEqual(agentListQuerySchema.parse({ isActive: "false", page: "2" }), { isActive: false, page: 2, pageSize: 20 });
});

test("Agent list query always scopes to its organization", () => {
  const where = buildAgentWhere("org-a", agentListQuerySchema.parse({ search: "test", isActive: "true" }));
  assert.equal(where.organizationId, "org-a");
  assert.equal(where.isActive, true);
  assert.equal(JSON.stringify(where).includes("org-b"), false);
});

test("Agent College reference lookup requires the authenticated organization", async () => {
  assert.deepEqual(agentCollegeReferenceWhere("org-a", "college-b"), { id: "college-b", organizationId: "org-a" });
  await assert.rejects(
    assertAgentCollegeInOrganization("org-a", "college-b", async (where) => {
      assert.deepEqual(where, { id: "college-b", organizationId: "org-a" });
      return null;
    }),
    (error: unknown) => error instanceof ApiError && error.status === 400,
  );
});

test("Organization Admin and Admission agents:manage holders can mutate Agents", () => {
  assert.doesNotThrow(() => assertAgentMutationRole("CRM_ORGANIZATION_ADMIN", undefined));
  assert.throws(() => assertAgentMutationRole("ADMISSION", "NONE"), ApiError);
  assert.throws(() => assertAgentMutationRole("ADMISSION", undefined), ApiError);
  assert.throws(() => assertAgentMutationRole("COUNSELLOR", "ALL"), ApiError);
  assert.doesNotThrow(() => assertAgentMutationRole("ADMISSION", "ALL"));
});

test("Agent AuditLog metadata records the actor role", async () => {
  let entry: unknown;
  const tx = { auditLog: { create: async ({ data }: { data: unknown }) => { entry = data; return data; } } } as unknown as Prisma.TransactionClient;
  await writeAgentAudit(tx, "org-a", { actorUserId: "admin-a", actorRole: "CRM_ORGANIZATION_ADMIN" }, "agent.created", "agent-a");
  assert.deepEqual(entry, {
    organizationId: "org-a", actorUserId: "admin-a", action: "agent.created", recordType: "Agent", recordId: "agent-a",
    metadata: { actorRole: "CRM_ORGANIZATION_ADMIN" }, ipAddress: undefined, userAgent: undefined,
  });
});

test("Organization Admin remains unable to update or reassign Agent Students", () => {
  assert.throws(() => requireAgentStudentManageAccess("CRM_ORGANIZATION_ADMIN", "ALL"), ApiError);
  assert.throws(() => requireAgentStudentStatusAccess({ role: "CRM_ORGANIZATION_ADMIN", permissionScope: "ALL", userId: "admin-a", assignedEmployeeId: "employee-a" }), ApiError);
});

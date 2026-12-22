import assert from "node:assert/strict";
import test from "node:test";
import { leadScopeWhere, selectRoundRobinAssignee } from "./service.js";

test("Internal CRM counsellors are limited to leads assigned to themselves", async () => {
  const tx = {
    user: { findFirst: async () => ({ role: "COUNSELLOR" }) },
  } as never;
  assert.deepEqual(
    await leadScopeWhere(tx, {
      organizationId: "org-a",
      userId: "counsellor-a",
      workspaceType: "INTERNAL",
      scope: "ALL",
    }),
    { assignedToId: "counsellor-a" },
  );
});

test("SaaS counsellor record scope behavior is unchanged", async () => {
  const tx = {
    user: { findFirst: async () => ({ role: "COUNSELLOR" }) },
  } as never;
  assert.deepEqual(
    await leadScopeWhere(tx, {
      organizationId: "org-a",
      userId: "counsellor-a",
      workspaceType: "SAAS",
      scope: "SELF",
    }),
    {
      OR: [
        { ownerId: { in: ["counsellor-a"] } },
        { assignedToId: { in: ["counsellor-a"] } },
      ],
    },
  );
});

test("round-robin selects active employees with any leads:read grant and advances", async () => {
  const employees = [
    { id: "admin", role: "CRM_ORGANIZATION_ADMIN", customRole: null },
    { id: "reader", role: "SALES_REPRESENTATIVE", customRole: null },
    { id: "custom", role: "SALES_REPRESENTATIVE", customRole: { active: true, grants: [{ scope: "SELF" }] } },
    { id: "denied", role: "SUPPORT_AGENT", customRole: null },
  ];
  let lastAssignedUserId: string | null = null;
  const tx = {
    $executeRaw: async () => 1,
    user: {
      findMany: async () => employees,
      findFirst: async ({ where }: { where: { id: string } }) => {
        const employee = employees.find(({ id }) => id === where.id);
        return employee ? {
          role: employee.role,
          permissionMode: "INHERIT",
          customPermissions: [],
          customRole: employee.customRole ? { active: true, grants: [{ scope: "SELF" }] } : null,
        } : null;
      },
    },
    roleGrant: {
      findUnique: async ({ where }: { where: { organizationId_role_permission: { role: string } } }) => ({
        scope: where.organizationId_role_permission.role === "CRM_ORGANIZATION_ADMIN" ? "ALL" : "NONE",
      }),
    },
    leadAssignmentCursor: {
      findUnique: async () => lastAssignedUserId ? { lastAssignedUserId } : null,
      upsert: async ({ create, update }: { create: { lastAssignedUserId: string }; update: { lastAssignedUserId: string } }) => {
        lastAssignedUserId = create.lastAssignedUserId ?? update.lastAssignedUserId;
      },
    },
  } as never;

  assert.equal(await selectRoundRobinAssignee(tx, "org-a", "SAAS"), "admin");
  assert.equal(await selectRoundRobinAssignee(tx, "org-a", "SAAS"), "custom");
  assert.equal(await selectRoundRobinAssignee(tx, "org-a", "SAAS"), "admin");
});

test("round-robin returns no assignee when nobody can read leads", async () => {
  const tx = {
    $executeRaw: async () => 1,
    user: {
      findMany: async () => [{ id: "denied", role: "SUPPORT_AGENT", customRole: null }],
      findFirst: async () => ({ role: "SUPPORT_AGENT", permissionMode: "INHERIT", customPermissions: [], customRole: null }),
    },
    roleGrant: { findUnique: async () => ({ scope: "NONE" }) },
  } as never;
  assert.equal(await selectRoundRobinAssignee(tx, "org-a", "SAAS"), null);
});

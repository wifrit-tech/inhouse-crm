import assert from "node:assert/strict";
import test from "node:test";
import { customRoleCodeSchema } from "@crm/shared";
import {
  LEAD_MANAGER_ROLE_CODE,
  leadManagerPermissions,
  seedLeadManagerRole,
} from "./lead-manager-role.js";

const run = async (existing: { id: string } | null) => {
  const created: Array<Record<string, unknown>> = [];
  let where: Record<string, unknown> = {};
  const added = await seedLeadManagerRole(
    {
      $executeRaw: async () => 1,
      customRole: {
        findFirst: async (args: { where: Record<string, unknown> }) => {
          where = args.where;
          return existing;
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          created.push(data);
          return data;
        },
      },
    } as never,
    "org-test",
  );
  return { added, created, where };
};

test("the Lead Manager role is created inside its organization with lead access only", async () => {
  const { added, created, where } = await run(null);
  assert.equal(added, true);
  assert.equal(where.organizationId, "org-test");
  assert.equal(created[0]?.organizationId, "org-test");
  assert.equal(created[0]?.code, customRoleCodeSchema.parse(LEAD_MANAGER_ROLE_CODE));
  for (const permission of leadManagerPermissions)
    assert.match(permission, /^(leads|reports):/);
});

test("an existing Lead Manager role is left unchanged", async () => {
  const { added, created } = await run({ id: "role-a" });
  assert.equal(added, false);
  assert.equal(created.length, 0);
});

import assert from "node:assert/strict";
import test from "node:test";
import { LEAD_SOURCE_VALUES } from "@crm/shared";
import { defaultLeadSources, seedLeadSources } from "./source-seed.js";

test("default lead sources cover every lead source value", () => {
  assert.deepEqual(
    defaultLeadSources.map(({ code }) => code).sort(),
    [...LEAD_SOURCE_VALUES].sort(),
  );
});

test("lead source seeding is tenant-scoped and skips existing values", async () => {
  let args: unknown;
  await seedLeadSources(
    {
      $executeRaw: async () => 1,
      leadSource: {
        createMany: async (input: unknown) => {
          args = input;
          return { count: 0 };
        },
      },
    } as never,
    "org-test",
  );
  assert.deepEqual(args, {
    data: defaultLeadSources.map((source) => ({ ...source, organizationId: "org-test" })),
    skipDuplicates: true,
  });
});

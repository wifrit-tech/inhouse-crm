import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import { LEAD_VIEW_VALUES, leadStatsQuerySchema, listLeadsQuerySchema } from "@crm/shared";
import { getLeadDashboardInTransaction, type RequestActor } from "./service.js";
import { LeadApiError } from "./http.js";

const actor = (overrides: Partial<RequestActor> = {}): RequestActor => ({
  organizationId: "org-a",
  userId: "user-a",
  workspaceType: "INTERNAL",
  scope: "ALL",
  ...overrides,
});

const makeTx = (role = "SALES_REPRESENTATIVE") => {
  const leadWheres: Array<Record<string, unknown>> = [];
  const otherWheres: Array<Record<string, unknown>> = [];
  const rawValues: unknown[][] = [];
  const tx = {
    $queryRaw: async (query: { values: unknown[] }) => {
      rawValues.push(query.values);
      return [];
    },
    teamMember: { findMany: async () => [] },
    user: {
      findFirst: async () => ({ role, managedBranches: [] }),
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        otherWheres.push(where);
        return [];
      },
    },
    branch: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        otherWheres.push(where);
        return [];
      },
    },
    lead: {
      count: async ({ where }: { where: Record<string, unknown> }) => {
        leadWheres.push(where);
        return 0;
      },
      groupBy: async ({ where }: { where: Record<string, unknown> }) => {
        leadWheres.push(where);
        return [];
      },
    },
  };
  return { tx: tx as never, leadWheres, otherWheres, rawValues };
};

/** Every query is either the base filter itself or that filter combined with a view. */
const baseOf = (where: Record<string, unknown>) =>
  "organizationId" in where ? where : (where.AND as Array<Record<string, unknown>>)[0]!;

test("dashboard counts stay inside the caller's organization and visible leads", async () => {
  const { tx, leadWheres, otherWheres, rawValues } = makeTx("COUNSELLOR");
  const result = await getLeadDashboardInTransaction(tx, actor({ scope: "SELF" }), leadStatsQuerySchema.parse({}));
  assert.deepEqual(Object.keys(result.views).sort(), [...LEAD_VIEW_VALUES].sort());
  assert.ok(leadWheres.length > LEAD_VIEW_VALUES.length);
  for (const where of leadWheres) {
    const base = baseOf(where);
    assert.equal(base.organizationId, "org-a");
    assert.equal(base.deletedAt, null);
    assert.deepEqual((base.AND as unknown[])[0], { assignedToId: "user-a" });
  }
  for (const where of otherWheres) assert.equal(where.organizationId, "org-a");
  for (const values of rawValues) assert.equal(values[0], "org-a");
});

test("dashboard is refused without a record scope", async () => {
  const { tx, leadWheres } = makeTx();
  await assert.rejects(
    getLeadDashboardInTransaction(tx, actor({ scope: "NONE" }), leadStatsQuerySchema.parse({})),
    (error: unknown) => error instanceof LeadApiError && error.status === 403,
  );
  assert.equal(leadWheres.length, 0);
});

test("lead list accepts known views only", () => {
  assert.equal(listLeadsQuerySchema.parse({ view: "OVERDUE" }).view, "OVERDUE");
  assert.equal(listLeadsQuerySchema.safeParse({ view: "EVERYTHING" }).success, false);
  assert.equal(listLeadsQuerySchema.safeParse({ organizationId: "org-b" }).success, false);
});

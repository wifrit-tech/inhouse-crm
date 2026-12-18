import assert from "node:assert/strict";
import test from "node:test";
import {
  assignLeadSchema,
  bulkAssignLeadsSchema,
  bulkUpdateLeadStatusSchema,
  createCrmLeadSchema,
  listLeadsQuerySchema,
  leadStatsQuerySchema,
  markLeadLostSchema,
  updateLeadSchema,
  normalizeLeadEmail,
  normalizeLeadPhone,
} from "@crm/shared";
import { LeadApiError, leadErrorHandler } from "./http.js";
import { leadListResponse } from "./crm-routes.js";
import { assertMarkLostPermission } from "./auth.js";

test("lead create normalizes phone and email and applies safe defaults", () => {
  const parsed = createCrmLeadSchema.parse({
    name: "  Alex Example  ",
    phone: "+919876543210",
    email: " Alex@Example.Test ",
    source: "WEBSITE",
    purpose: "COURSE_ENQUIRY",
  });
  assert.equal(parsed.name, "Alex Example");
  assert.equal(parsed.status, "NEW");
  assert.equal(normalizeLeadPhone(parsed.phone), "919876543210");
  assert.equal(normalizeLeadEmail(parsed.email), "alex@example.test");
});

test("Indian phone variants normalize to one database key and require phone or email", () => {
  assert.equal(normalizeLeadPhone("+91 98765 43210"), "919876543210");
  assert.equal(normalizeLeadPhone("09876543210"), "919876543210");
  assert.equal(normalizeLeadPhone("9876543210"), "919876543210");
  assert.equal(createCrmLeadSchema.safeParse({ name: "A", source: "MANUAL", purpose: "OTHER", purposeNote: "x" }).success, false);
});

test("lead schemas reject tenant, creator, assignment and lost-status mass assignment", () => {
  assert.equal(
    createCrmLeadSchema.safeParse({
      name: "Lead",
      source: "MANUAL",
      organizationId: "org-b",
    }).success,
    false,
  );
  assert.equal(
    updateLeadSchema.safeParse({ assignedToId: "user-b" }).success,
    false,
  );
  assert.equal(
    updateLeadSchema.safeParse({ createdById: "user-b" }).success,
    false,
  );
  assert.equal(updateLeadSchema.safeParse({ status: "LOST" }).success, false);
  assert.equal(updateLeadSchema.safeParse({ status: "LOST", lostReason: "Selected another provider" }).success, true);
  assert.equal(createCrmLeadSchema.safeParse({ name: "Lead", source: "MANUAL", purpose: "OTHER" }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ name: "Lead", phone: "9876543210", source: "MANUAL", purpose: "OTHER", purposeNote: "Referral" }).success, true);
});

test("assignment and lost schemas require their explicit endpoint fields", () => {
  assert.equal(assignLeadSchema.safeParse({}).success, false);
  assert.equal(markLeadLostSchema.safeParse({}).success, false);
  assert.equal(
    markLeadLostSchema.safeParse({ lostReason: "Changed provider" }).success,
    true,
  );
});

test("marking LOST requires a second leads:mark-lost grant", () => {
  assert.throws(() => assertMarkLostPermission("NONE"), (error: unknown) => error instanceof LeadApiError && error.status === 403);
  assert.doesNotThrow(() => assertMarkLostPermission("TEAM"));
});

test("bulk lead schemas enforce limits, unique IDs, and non-lost statuses", () => {
  assert.equal(
    bulkAssignLeadsSchema.safeParse({
      leadIds: ["lead-a", "lead-b"],
      assignedToId: "user-a",
    }).success,
    true,
  );
  assert.equal(
    bulkAssignLeadsSchema.safeParse({
      leadIds: ["lead-a", "lead-a"],
      assignedToId: "user-a",
    }).success,
    false,
  );
  assert.equal(
    bulkAssignLeadsSchema.safeParse({
      leadIds: Array.from({ length: 101 }, (_, index) => `lead-${index}`),
      assignedToId: "user-a",
    }).success,
    false,
  );
  assert.equal(
    bulkUpdateLeadStatusSchema.safeParse({ leadIds: ["lead-a"], status: "CONVERTED" }).success,
    true,
  );
  assert.equal(
    bulkUpdateLeadStatusSchema.safeParse({ leadIds: ["lead-a"], status: "LOST" }).success,
    false,
  );
});

test("lead list rejects page sizes above 100 and unsupported sort fields", () => {
  assert.equal(listLeadsQuerySchema.safeParse({ limit: "101" }).success, false);
  assert.equal(
    listLeadsQuerySchema.safeParse({ sortBy: "email" }).success,
    false,
  );
  assert.equal(listLeadsQuerySchema.parse({ limit: "100" }).limit, 100);
  assert.deepEqual(listLeadsQuerySchema.parse({ id: "lead-a" }).id, "lead-a");
});

test("GET /leads?id= keeps the list array and pagination metadata response shape", () => {
  const parsed = listLeadsQuerySchema.parse({ id: "lead-a" });
  assert.equal(parsed.id, "lead-a");
  assert.deepEqual(leadListResponse({ items: [{ id: "lead-a" }], total: 1, page: 1, limit: 20 }), {
    success: true,
    message: "Leads fetched successfully",
    data: [{ id: "lead-a" }],
    meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
  });
});

test("lead stats filters validate dates, enums, and the 366-day maximum", () => {
  assert.equal(
    leadStatsQuerySchema.safeParse({
      dateFrom: "2026-01-01T00:00:00.000Z",
      dateTo: "2027-01-02T00:00:00.000Z",
      source: "WEBSITE",
      branchId: "branch-a",
    }).success,
    true,
  );
  assert.equal(
    leadStatsQuerySchema.safeParse({
      dateFrom: "2026-01-01T00:00:00.000Z",
      dateTo: "2027-01-03T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(
    leadStatsQuerySchema.safeParse({
      dateFrom: "2026-02-01T00:00:00.000Z",
      dateTo: "2026-01-01T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(leadStatsQuerySchema.safeParse({ source: "INVALID" }).success, false);
  assert.equal(leadStatsQuerySchema.safeParse({ dateFrom: "invalid" }).success, false);
});

test("lead errors use the Leads envelope and do not expose hidden duplicate IDs", () => {
  const responses: Array<{ status: number; body: unknown }> = [];
  const res = {
    headersSent: false,
    status(status: number) {
      return {
        json(body: unknown) {
          responses.push({ status, body });
        },
      };
    },
  } as never;
  leadErrorHandler(
    new LeadApiError(409, "DUPLICATE_LEAD", "Duplicate"),
    {} as never,
    res,
    () => {},
  );
  assert.deepEqual(responses, [
    {
      status: 409,
      body: { success: false, message: "Duplicate", code: "DUPLICATE_LEAD" },
    },
  ]);
});

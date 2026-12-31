import assert from "node:assert/strict";
import test from "node:test";
import { shownMoment } from "./export.js";
import { translationExportQuerySchema, translationListQuerySchema } from "./filters.js";
import { applySchema, receiveSchema, undoSchema } from "./service.js";

test("list filters are split, limited and strict", () => {
  const parsed = translationListQuerySchema.parse({ statuses: "PENDING,APPLIED", translatorIds: "a, b,,a", collegeType: "SELF" });
  assert.deepEqual(parsed.statuses, ["PENDING", "APPLIED"]);
  assert.deepEqual(parsed.translatorIds, ["a", "b"]);
  assert.equal(translationListQuerySchema.parse({}).statuses, undefined);
  for (const query of [{ statuses: "LOST" }, { collegeType: "MEDIATOR" }, { dateFrom: "22-12-2026" }, { pageSize: "101" }, { organizationId: "other" }])
    assert.equal(translationListQuerySchema.safeParse(query).success, false, JSON.stringify(query));
  assert.equal(translationExportQuerySchema.safeParse({ format: "exe" }).success, false);
});

test("actions take a limited list of students and nothing about the organization", () => {
  assert.deepEqual(applySchema.parse({ applicationIds: ["a", "a", "b"], translatorId: "t" }).applicationIds, ["a", "b"]);
  assert.equal(applySchema.safeParse({ applicationIds: ["a"] }).success, false, "a translator is needed");
  assert.equal(applySchema.safeParse({ applicationIds: ["a"], translatorId: "t", organizationId: "other" }).success, false);
  assert.equal(receiveSchema.safeParse({ applicationIds: [] }).success, false);
  assert.equal(receiveSchema.safeParse({ applicationIds: Array.from({ length: 101 }, String) }).success, false);
  assert.equal(undoSchema.safeParse({ from: "PENDING" }).success, false);
});

test("exports show moments in India time", () => {
  assert.equal(shownMoment(new Date("2026-12-15T21:28:00Z")), "16-12-2026 02:58 AM");
  assert.equal(shownMoment(new Date("2026-12-16T18:35:00Z")), "17-12-2026 12:05 AM");
});

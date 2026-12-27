import assert from "node:assert/strict";
import test from "node:test";
import { branchCreateSchema, branchListSchema, branchUpdateSchema, buildBranchWhere } from "./schema.js";

test("a branch needs only a title and a state", () => {
  assert.deepEqual(branchCreateSchema.parse({ branchName: " Pune ", stateId: "s1" }), { branchName: "Pune", stateId: "s1" });
  assert.equal(branchCreateSchema.safeParse({ branchName: " ", stateId: "s1" }).success, false);
  assert.equal(branchCreateSchema.safeParse({ branchName: "Pune" }).success, false);
});

test("an omitted field is kept and an empty field is cleared", () => {
  assert.deepEqual(branchUpdateSchema.parse({ isActive: false }), { isActive: false });
  assert.deepEqual(
    branchUpdateSchema.parse({ city: "", address: null, contactNumber: "", openingDate: "", branchTypeId: "" }),
    { city: null, address: null, contactNumber: null, openingDate: null, branchTypeId: null },
  );
});

test("the opening date and phone must be real", () => {
  assert.equal(branchUpdateSchema.parse({ openingDate: "2024-02-29" }).openingDate?.toISOString(), "2024-02-29T00:00:00.000Z");
  for (const openingDate of ["2023-02-29", "2024-13-01", "29-02-2024", "soon"]) assert.equal(branchUpdateSchema.safeParse({ openingDate }).success, false, openingDate);
  for (const contactNumber of ["9876543210", "+91 98765 43210"]) assert.equal(branchUpdateSchema.safeParse({ contactNumber }).success, true, contactNumber);
  for (const contactNumber of ["12345", "phone"]) assert.equal(branchUpdateSchema.safeParse({ contactNumber }).success, false, contactNumber);
});

test("organization details from the request are dropped", () => {
  const parsed = branchCreateSchema.parse({ branchName: "Pune", stateId: "s1", organizationId: "other", branchNumber: 9 });
  assert.equal("organizationId" in parsed || "branchNumber" in parsed, false);
});

test("list filters stay inside the organization and the permitted branches", () => {
  const where = buildBranchWhere("org-a", ["b1"], branchListSchema.parse({ search: "12", stateId: "s1", status: "INACTIVE" }));
  assert.equal(where.organizationId, "org-a");
  assert.deepEqual(where.id, { in: ["b1"] });
  assert.equal(where.isActive, false);
  assert.equal(where.stateId, "s1");
  assert.ok(where.OR?.some((item) => "branchNumber" in item && item.branchNumber === 12));
  assert.deepEqual(buildBranchWhere("org-a", null, branchListSchema.parse({})), { organizationId: "org-a" });
  assert.equal(branchListSchema.safeParse({ limit: "101" }).success, false);
});

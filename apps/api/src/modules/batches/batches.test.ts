import assert from "node:assert/strict";
import test from "node:test";
import { buildExport } from "./export.js";
import { batchExportQuerySchema, batchListQuerySchema } from "./filters.js";
import { batchPermissionChanges } from "./history.js";
import { batchCreateSchema, batchUpdateSchema } from "./service.js";

const batch = { batchNo: " 13 ", name: "SAMARA 8th BATCH", collegeId: "college", departureDate: "2026-12-22" };

test("a batch needs a number, a name, a college and a date, and takes nothing else", () => {
  const parsed = batchCreateSchema.parse(batch);
  assert.equal(parsed.batchNo, "13");
  assert.equal(parsed.flyStatus, "NOT_FLY");
  for (const field of ["batchNo", "name", "collegeId", "departureDate"])
    assert.equal(batchCreateSchema.safeParse({ ...batch, [field]: "" }).success, false, field);
  assert.equal(batchCreateSchema.safeParse({ ...batch, departureDate: "22-12-2026" }).success, false);
  assert.equal(batchCreateSchema.safeParse({ ...batch, organizationId: "other" }).success, false);
  assert.equal(batchUpdateSchema.safeParse(batch).success, false, "an update always says the fly status");
});

test("list filters are split, limited and strict", () => {
  const parsed = batchListQuerySchema.parse({ batchIds: "a, b,,a", page: "2" });
  assert.deepEqual(parsed.batchIds, ["a", "b"]);
  assert.equal(parsed.page, 2);
  assert.equal(parsed.pageSize, 20);
  for (const query of [{ pageSize: "101" }, { flyStatus: "MAYBE" }, { batchDateFrom: "22-12-2026" }, { organizationId: "other" }])
    assert.equal(batchListQuerySchema.safeParse(query).success, false, JSON.stringify(query));
  assert.equal(batchExportQuerySchema.safeParse({ format: "exe" }).success, false);
});

test("exports keep every row and do not run formulas", async () => {
  const sheet = {
    title: "Batches",
    columns: [{ header: "#", width: 6 }, { header: "Student Name", width: 20 }],
    cells: Array.from({ length: 200 }, (_, i) => [i + 1, i ? `Student ${i}, "A"` : "=1+1"]),
  };
  const csv = (await buildExport("csv", sheet)).body.toString("utf8");
  assert.ok(csv.startsWith('\uFEFF"#","Student Name"\r\n'));
  assert.equal(csv.trimEnd().split("\r\n").length, 201);
  assert.ok(csv.includes(`"1","'=1+1"`), "a formula is stored as text");
  assert.ok(csv.includes('"2","Student 1, ""A"""'));
  assert.equal((await buildExport("xlsx", sheet)).body.subarray(0, 2).toString(), "PK");
  const pdf = (await buildExport("pdf", sheet)).body;
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok((pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length > 1, "a long list continues on the next page");
});

test("permission history shows only batch permissions that changed", () => {
  const changes = batchPermissionChanges({
    oldValue: [{ permissionId: "batches:read", effect: "ALLOW" }, { permissionId: "leads:read", effect: "DENY" }],
    newValue: [{ permissionId: "batches:read", effect: "ALLOW" }, { permissionId: "batches:edit", effect: "ALLOW" }],
  });
  assert.deepEqual(changes, [{ permission: "batches:edit", from: null, to: "ALLOW" }]);
  assert.deepEqual(batchPermissionChanges(null), []);
});

import assert from "node:assert/strict";
import test from "node:test";
import { withActivityEmployeeNames } from "./service.js";

test("activity shows current employee names, looked up inside the organization only", async () => {
  let where: any;
  const tx = { user: { findMany: async (args: any) => { where = args.where; return [{ id: "a", name: "Asha" }, { id: "b", name: "Ravi" }]; } } } as never;
  const rows = await withActivityEmployeeNames(tx, "org-a", [
    { id: "1", metadata: { fromEmployeeId: "a", toEmployeeId: "b" } },
    { id: "2", metadata: { fromEmployeeId: null, toEmployeeId: "gone" } },
    { id: "3", metadata: { noteId: "note" } },
    { id: "4", metadata: null },
  ]);
  assert.equal(where.organizationId, "org-a");
  assert.deepEqual([...where.id.in].sort(), ["a", "b", "gone"]);
  assert.deepEqual(rows.map(({ metadata }) => metadata), [
    { fromEmployeeId: "a", toEmployeeId: "b", fromEmployeeName: "Asha", toEmployeeName: "Ravi" },
    { fromEmployeeId: null, toEmployeeId: "gone", fromEmployeeName: null, toEmployeeName: "Former employee" },
    { noteId: "note" },
    null,
  ]);
});

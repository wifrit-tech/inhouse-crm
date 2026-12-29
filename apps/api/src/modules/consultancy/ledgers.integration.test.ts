import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { allow, call, inOrg, orgA, orgB } from "./consultancy-test-setup.js";

const ledgers = async (who: Parameters<typeof call>[0] = "admin") => (await call(who, "GET", "/ledgers")).json.data;

test("Manage Ledgers", async (t) => {
  let ledgerId = "";

  await t.test("needs both the page and Manage Ledgers", async () => {
    const requests = [["GET", "/ledgers"], ["POST", "/ledgers", { name: "Refused" }], ["PATCH", `/ledgers/${randomUUID()}`, { isActive: false }]] as const;
    const refused = async (who: Parameters<typeof call>[0], headers = {}) => {
      for (const [method, path, body] of requests) assert.equal((await call(who, method, path, body, headers)).status, 403, `${who} ${method}`);
    };
    for (const who of ["accounts", "counsellor", "student"] as const) await refused(who);
    await allow("accounts", ["consultancy:receivables", "consultancy:collect"]);
    await refused("accounts");
    await allow("counsellor", ["consultancy:manage-ledgers"]);
    await refused("counsellor");
    await allow("officer", CONSULTANCY_PERMISSIONS);
    await refused("officer");
    await refused("admin", { "x-test-workspace": "SAAS" });
    assert.deepEqual(await ledgers(), []);
  });

  await t.test("the admin adds and edits a ledger", async () => {
    const added = await call("admin", "POST", "/ledgers", { name: "  Main account ", bankAccount: "Test Bank 0001", company: "" });
    assert.equal(added.status, 201, JSON.stringify(added.json));
    ledgerId = added.json.data.id;
    assert.deepEqual(added.json.data, { id: ledgerId, name: "Main account", bankAccount: "Test Bank 0001", company: null, isActive: true });

    const edited = await call("admin", "PATCH", `/ledgers/${ledgerId}`, { name: "Main", company: "Test Company" });
    assert.equal(edited.status, 200, JSON.stringify(edited.json));
    assert.deepEqual(await ledgers(), [{ id: ledgerId, name: "Main", bankAccount: "Test Bank 0001", company: "Test Company", isActive: true, paymentCount: 0 }]);
  });

  await t.test("the same name and bank account cannot be added twice, even at the same moment", async () => {
    assert.equal((await call("admin", "POST", "/ledgers", { name: "MAIN", bankAccount: "test bank 0001" })).json.error, "LEDGER_EXISTS");
    // One company can have the same ledger name at two banks.
    const second = await call("admin", "POST", "/ledgers", { name: "Main", bankAccount: "Test Bank 0002" });
    assert.equal(second.status, 201);
    const clash = await call("admin", "PATCH", `/ledgers/${second.json.data.id}`, { bankAccount: "Test Bank 0001" });
    assert.deepEqual([clash.status, clash.json.error], [409, "LEDGER_EXISTS"]);
    const together = await Promise.all([1, 2].map(() => call("admin", "POST", "/ledgers", { name: "Twice" })));
    assert.deepEqual(together.map(({ status }) => status).sort(), [201, 409]);
  });

  await t.test("a ledger can be deactivated and activated again, but not deleted", async () => {
    for (const isActive of [false, true]) {
      const { status, json } = await call("admin", "PATCH", `/ledgers/${ledgerId}`, { isActive });
      assert.deepEqual([status, json.data.isActive], [200, isActive]);
    }
    assert.equal((await call("admin", "DELETE", `/ledgers/${ledgerId}`)).status, 404);
  });

  await t.test("wrong input is refused", async () => {
    for (const body of [{}, { name: " " }, { name: "x".repeat(121) }, { name: "A", organizationId: orgB }, { name: 5 }])
      assert.equal((await call("admin", "POST", "/ledgers", body)).status, 400, JSON.stringify(body));
    for (const body of [{}, { name: "" }, { isActive: "no" }, { organizationId: orgB }])
      assert.equal((await call("admin", "PATCH", `/ledgers/${ledgerId}`, body)).status, 400, JSON.stringify(body));
  });

  await t.test("another organization neither sees nor changes them", async () => {
    assert.deepEqual(await ledgers("foreignAdmin"), []);
    assert.equal((await call("foreignAdmin", "PATCH", `/ledgers/${ledgerId}`, { name: "Taken" })).status, 404);
  });

  await t.test("changes are logged without the bank account number", async () => {
    const logs = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, recordId: ledgerId }, orderBy: { createdAt: "asc" }, select: { action: true, metadata: true } }));
    assert.deepEqual(logs.map(({ action }: any) => action), ["consultancy.ledger_added", "consultancy.ledger_changed", "consultancy.ledger_deactivated", "consultancy.ledger_activated"]);
    assert.ok(!JSON.stringify(logs).includes("0001"));
  });
});

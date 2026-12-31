import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { allow, call, inOrg, orgA, students, users, type Who } from "./consultancy-test-setup.js";
import { consultancyRouter } from "./routes.js";

type Permission = (typeof CONSULTANCY_PERMISSIONS)[number] | "payments:write";
const LIST: Permission = "consultancy:students", DUES: Permission = "consultancy:receivables", GONE: Permission = "consultancy:cancelled", RECEIPTS: Permission = "consultancy:verify-receipts", MONEY: Permission = "payments:write";
/** Every route, with each set of permissions that opens it. */
const ROUTES: Record<string, Permission[][]> = {
  "GET /students": [[LIST]],
  "GET /students/summary": [[LIST]],
  "GET /reference-data": [[LIST], [DUES], [GONE]],
  "GET /export/students": [[LIST, "consultancy:export"]],
  "GET /receivables": [[DUES]],
  "GET /receivables/summary": [[DUES]],
  "GET /export/receivables": [[DUES, "consultancy:export"]],
  "GET /cancelled": [[GONE]],
  "GET /cancelled/summary": [[GONE]],
  "GET /export/cancelled": [[GONE, "consultancy:export"]],
  "GET /receipts": [[RECEIPTS]],
  "GET /receipts/summary": [[RECEIPTS]],
  "GET /receipts/:paymentId": [[RECEIPTS]],
  "GET /receipts/:paymentId/file": [[RECEIPTS]],
  "PATCH /receipts/:paymentId": [[RECEIPTS]],
  "GET /refunds": [[MONEY]],
  "GET /refunds/summary": [[MONEY]],
  "GET /refunds/students/:studentId": [[MONEY]],
  "GET /refunds/students/:studentId/payments/:paymentId/file": [[MONEY]],
  "PUT /refunds/students/:studentId/decision": [],
  "POST /refunds/:refundId/paid": [[MONEY]],
  "POST /refunds/:refundId/kept": [[MONEY]],
  "GET /refunds/:refundId/file": [[MONEY]],
  "GET /students/:studentId/fee": [[LIST, "consultancy:edit-fee"]],
  "PUT /students/:studentId/fee": [[LIST, "consultancy:edit-fee"]],
  "GET /students/:studentId/remarks": [[LIST, "consultancy:remarks"]],
  "POST /students/:studentId/remarks": [[LIST, "consultancy:remarks"]],
  "GET /ledgers": [[DUES, "consultancy:manage-ledgers"]],
  "POST /ledgers": [[DUES, "consultancy:manage-ledgers"]],
  "PATCH /ledgers/:ledgerId": [[DUES, "consultancy:manage-ledgers"]],
  "GET /students/:studentId/payment-form": [[DUES, "consultancy:collect"]],
  "POST /students/:studentId/payments": [[DUES, "consultancy:collect"]],
  "PATCH /students/:studentId/payments/:entryId/cheque": [[DUES, "consultancy:collect"]],
  "GET /students/:studentId/photo": [[DUES, "consultancy:collect"], [DUES, "consultancy:statement"], [GONE, "consultancy:statement"]],
  "GET /students/:studentId/statement": [[DUES, "consultancy:statement"], [GONE, "consultancy:statement"]],
  "GET /students/:studentId/payments/:entryId/files/:index": [[DUES, "consultancy:statement"], [GONE, "consultancy:statement"]],
  "POST /students/:studentId/entries/:entryId/reversal": [[DUES, "consultancy:statement", "consultancy:reverse"]],
};
/** Without a body or format, a route that lets the person in answers 400, 404 or 415 and changes nothing. */
const statusOf = async (who: Who, route: string, headers = {}) => {
  const [method, path] = route.split(" ") as [string, string];
  const url = path.replace(":studentId", students.mine).replace(":entryId", randomUUID()).replace(":ledgerId", randomUUID()).replace(":paymentId", randomUUID()).replace(":refundId", randomUUID()).replace(":index", "0");
  return (await call(who, method, url, undefined, headers)).status;
};
const allRoutes = Object.keys(ROUTES);
/** Accounts records what the Admin decided, so the Admin cannot. Only the Admin decides, whatever others hold. */
const NOT_ADMIN = ["POST /refunds/:refundId/paid", "POST /refunds/:refundId/kept"];
const setPermissions = async (who: Who, permissions: readonly string[]) => {
  await inOrg(orgA, (tx) => tx.userPermission.deleteMany({ where: { organizationId: orgA, userId: users[who].id } }));
  await allow(who, permissions);
};
const opened = async (who: Who, headers = {}) => {
  const statuses = await Promise.all(allRoutes.map((route) => statusOf(who, route, headers)));
  assert.ok(statuses.every((status) => status < 500), JSON.stringify(statuses));
  return allRoutes.filter((_, i) => statuses[i] !== 403);
};

test("who may use each Consultancy route", async (t) => {
  await t.test("the table above has every route of the module", () => {
    const routes = (consultancyRouter as any).stack.flatMap(({ route }: any) => (route ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`) : []));
    assert.deepEqual(routes.sort(), [...allRoutes].sort());
  });

  await t.test("the Organization Admin opens all but the records of Accounts, and nobody else any at first", async () => {
    assert.deepEqual(await opened("admin"), allRoutes.filter((route) => !NOT_ADMIN.includes(route)));
    for (const who of ["accounts", "counsellor", "otherCounsellor", "officer", "student"] as const) assert.deepEqual(await opened(who), [], who);
  });

  await t.test("a SAAS workspace, Admission staff and students are refused even with every permission", async () => {
    assert.deepEqual(await opened("admin", { "x-test-workspace": "SAAS" }), []);
    for (const who of ["officer", "student"] as const) {
      await setPermissions(who, [...CONSULTANCY_PERMISSIONS, MONEY]);
      assert.deepEqual(await opened(who), [], who);
    }
  });

  await t.test("a route opens with its permissions, and not when one of them is missing", async () => {
    for (const who of ["accounts", "counsellor"] as const) {
      // Each page with each action, each page alone and each action alone.
      const pages: readonly Permission[] = [LIST, DUES, GONE], actions = CONSULTANCY_PERMISSIONS.filter((permission) => !pages.includes(permission));
      const sets: Permission[][] = [...CONSULTANCY_PERMISSIONS.map((permission) => [permission]), ...pages.flatMap((page) => actions.map((action) => [page, action])), [DUES, "consultancy:statement", "consultancy:reverse"], [MONEY]];
      for (const held of sets) {
        await setPermissions(who, held);
        const expected = allRoutes.filter((route) => ROUTES[route]!.some((needed) => needed.every((permission) => held.includes(permission))));
        assert.deepEqual(await opened(who), expected, `${who} with ${held.join(" and ")}`);
      }
    }
  });
});

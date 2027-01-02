import assert from "node:assert/strict";
import test from "node:test";
import { DOCUMENT_HANDOVER_PERMISSIONS } from "@crm/shared";
import { call, ids, inOrg, orgA, request, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { ALL as HARD_COPY, LEADS, ok, setPermissions, stats as hardCopyStats, type Student } from "../hard-copies/hard-copies-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { documentHandoverRouter } from "./routes.js";
import { ALL, form, give, handIn, MANAGE, papers, prepareHandovers, receipt, ROOT, stats, VIEW } from "./handover-test-setup.js";

const ROUTES: Record<string, string[]> = {
  "GET /": [LEADS, VIEW],
  "GET /stats": [LEADS, VIEW],
  "GET /history": [LEADS, VIEW],
  "GET /reference-data": [LEADS, VIEW],
  "GET /students/:studentId": [LEADS, VIEW],
  "GET /:handoverId/receipt": [LEADS, VIEW],
  "POST /students/:studentId": [LEADS, VIEW, MANAGE],
};

test("Document Handover: who may see and do what", async (t) => {
  await prepareHandovers(t);
  const storage = useFakeCloudinary(t);
  await handIn("mine", "PASSPORT", "TWELFTH_MARKSHEET");
  await handIn("others", "PASSPORT", "TWELFTH_MARKSHEET");
  /** Without a form nothing changes, so a route that lets the person in answers 200, 400 or 404. */
  const opened = async (who: Who, headers = {}) => {
    const statuses = await Promise.all(Object.keys(ROUTES).map(async (route) => {
      const [method, path] = route.split(" ") as [string, string];
      return (await request(who, method, ROOT + path.replace(/^\/$/, "").replace(":studentId", students.mine).replace(":handoverId", "none"), undefined, headers)).status;
    }));
    assert.ok(statuses.every((status) => status < 500), JSON.stringify(statuses));
    return Object.keys(ROUTES).filter((_, i) => statuses[i] !== 403);
  };
  const shown = async (who: Who, path = "") => (await ok(call(who, "GET", `${ROOT}${path}`))).map(({ studentId }: any) => studentId).sort();

  await t.test("the list of routes and permissions is complete", () => {
    const routes = (documentHandoverRouter as any).stack.flatMap(({ route }: any) => (route ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`) : []));
    assert.deepEqual(routes.sort(), Object.keys(ROUTES).sort());
    assert.deepEqual([...DOCUMENT_HANDOVER_PERMISSIONS].sort(), [VIEW, MANAGE].sort());
  });

  await t.test("every role needs leads:read and the permission of the route, and Hard Copy permissions open nothing", async () => {
    assert.deepEqual(await opened("admin"), Object.keys(ROUTES));
    await Promise.all((["accounts", "counsellor", "officer"] as const).map(async (who) => {
      for (const held of [[], HARD_COPY, [VIEW, MANAGE], [LEADS, MANAGE], [LEADS, VIEW], ALL]) {
        await setPermissions(who, ...held);
        assert.deepEqual(await opened(who), Object.keys(ROUTES).filter((route) => ROUTES[route]!.every((permission) => held.includes(permission))), `${who} with ${held.join(" and ") || "nothing"}`);
      }
      await setPermissions(who);
    }));
  });

  await t.test("SAAS workspaces and students are refused, and another organization finds nothing", async () => {
    assert.deepEqual(await opened("admin", { "x-test-workspace": "SAAS" }), []);
    await setPermissions("student", ...ALL);
    assert.deepEqual(await opened("student"), []);
    await setPermissions("student");
    assert.deepEqual(await shown("foreignAdmin"), []);
    assert.deepEqual([(await stats("foreignAdmin")).ready, (await hardCopyStats("foreignAdmin")).total], [0, 0]);
    assert.equal((await call("foreignAdmin", "GET", `${ROOT}/students/${students.mine}`)).status, 404);
    assert.equal((await give("mine", {}, "foreignAdmin")).status, 404);
  });

  await t.test("a counsellor sees and hands over only for their own students, and access follows the lead", async () => {
    await setPermissions("counsellor", ...ALL);
    await setPermissions("otherCounsellor", LEADS, VIEW);
    assert.deepEqual(await shown("counsellor"), ids("mine"));
    assert.deepEqual([(await stats("counsellor")).ready, (await stats()).ready], [1, 2]);
    await setPermissions("counsellor", ...HARD_COPY);
    assert.deepEqual([(await hardCopyStats("counsellor")).total, (await hardCopyStats()).total], [1, 3]);
    await setPermissions("counsellor", ...ALL);
    assert.equal((await give("others", {}, "counsellor")).status, 404);
    assert.equal((await call("otherCounsellor", "POST", `${ROOT}/students/${students.others}`, await form("others"))).status, 403, "read only");
    assert.equal(storage.files.size, 0);
    assert.equal((await papers("others")).length, 2);

    const { handoverId } = await ok(give("mine", {}, "counsellor"));
    const sees = async (who: Who, ...names: Student[]) => {
      assert.equal((await stats(who)).handedOverTotal, names.length, who);
      assert.deepEqual(await shown(who, "/history"), ids(...names), who);
      assert.equal((await receipt(handoverId, who)).status, names.length ? 200 : 404, who);
    };
    await sees("counsellor", "mine");
    await sees("otherCounsellor");
    await sees("foreignAdmin");
    await setPermissions("accounts", ...HARD_COPY);
    assert.equal((await receipt(handoverId, "accounts")).status, 403);

    await inOrg(orgA, async (tx) => {
      const { leadId } = await tx.student.findUniqueOrThrow({ where: { id: students.mine } });
      await tx.lead.update({ where: { id: leadId }, data: { assignedToId: users.otherCounsellor.id } });
    });
    await sees("counsellor");
    await sees("otherCounsellor", "mine");
  });
});

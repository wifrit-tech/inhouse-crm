import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { allow, branches, call, fee, ids, inOrg, kazan, listed, orgA, orgB, request, samara, students, users, youtube } from "./consultancy-test-setup.js";

const entries = (studentId: string) =>
  inOrg(orgA, (tx) => tx.consultancyEntry.findMany({ where: { organizationId: orgA, studentId }, orderBy: { createdAt: "asc" } })) as Promise<any[]>;

test("the Student Consultancy List", async (t) => {
  const paths = ["/students", "/students/summary", "/reference-data", "/export/students?format=csv", `/students/${students.mine}/fee`, `/students/${students.mine}/remarks`];

  await t.test("only the Organization Admin has it at first", async () => {
    for (const who of ["accounts", "counsellor", "officer", "student"] as const)
      for (const path of paths) assert.equal((await call(who, "GET", path)).status, 403, `${who} ${path}`);
    for (const path of paths) assert.equal((await request("admin", "GET", path)).status, 200, path);
  });

  await t.test("SAAS workspaces and other organizations are kept out", async () => {
    for (const path of paths) assert.equal((await call("admin", "GET", path, undefined, { "x-test-workspace": "SAAS" })).status, 403, path);
    assert.deepEqual(await listed("foreignAdmin", "/students"), []);
    assert.equal((await call("foreignAdmin", "PUT", `/students/${students.mine}/fee`, fee("90000", null))).status, 404);
    assert.equal((await call("foreignAdmin", "GET", `/students/${students.mine}/fee`)).status, 404);
    assert.equal((await call("foreignAdmin", "POST", `/students/${students.mine}/remarks`, { remark: "x" })).status, 404);
    assert.equal((await call("foreignAdmin", "GET", `/students/${students.mine}/remarks`)).status, 404);
    assert.equal((await call("admin", "GET", `/students?organizationId=${orgB}`)).status, 400);
  });

  await t.test("the page permission alone opens the list but no action", async () => {
    await allow("accounts", ["consultancy:students"]);
    assert.deepEqual(await listed("accounts", "/students"), ids("mine", "cancelled", "others", "direct"));
    assert.equal((await call("accounts", "PUT", `/students/${students.mine}/fee`, fee("90000", null))).status, 403);
    for (const path of paths.slice(3)) assert.equal((await call("accounts", "GET", path)).status, 403, path);
    assert.equal((await call("accounts", "POST", `/students/${students.mine}/remarks`, { remark: "x" })).status, 403);
  });

  await t.test("an action permission without the page opens nothing", async () => {
    await allow("otherCounsellor", ["consultancy:edit-fee"]);
    assert.equal((await call("otherCounsellor", "GET", `/students/${students.others}/fee`)).status, 403);
  });

  await t.test("Admission staff stay blocked even with every permission", async () => {
    await allow("officer", CONSULTANCY_PERMISSIONS);
    for (const path of paths) assert.equal((await call("officer", "GET", path)).status, 403, path);
  });

  await t.test("a counsellor reaches only their own students, everywhere", async () => {
    await allow("counsellor", ["consultancy:students", "consultancy:edit-fee", "consultancy:remarks", "consultancy:export"]);
    assert.deepEqual(await listed("counsellor", "/students"), ids("mine", "cancelled"));
    assert.deepEqual(await listed("counsellor", `/students?counsellorIds=${users.otherCounsellor.id}`), []);
    assert.deepEqual((await call("counsellor", "GET", "/students/summary")).json.data, { total: 2, added: 0, pending: 1, cancelled: 1 });
    const { counsellors } = (await call("counsellor", "GET", "/reference-data")).json.data;
    assert.deepEqual(counsellors.map(({ id }: any) => id), [users.counsellor.id]);
    const file = await (await request("counsellor", "GET", "/export/students?format=csv&columns=fullName,feeStatus")).text();
    assert.ok(file.includes("Student mine") && !file.includes("Student others") && !file.includes("Student direct"));
    for (const studentId of [students.others, students.direct]) {
      assert.equal((await call("counsellor", "GET", `/students/${studentId}/fee`)).status, 404);
      assert.equal((await call("counsellor", "PUT", `/students/${studentId}/fee`, fee("90000", null))).status, 404);
      assert.equal((await call("counsellor", "POST", `/students/${studentId}/remarks`, { remark: "x" })).status, 404);
    }
  });

  await t.test("filters, search and sorting", async () => {
    const cases: Array<[string, string[]]> = [
      ["?feeStatus=PENDING", ids("mine", "others", "direct")],
      ["?feeStatus=CANCELLED", ids("cancelled")],
      [`?branchIds=${branches[1]}`, ids("others", "direct")],
      [`?branchIds=${branches.join(",")}&countries=Kazakhstan`, ids("mine", "others")],
      [`?collegeIds=${samara}`, ids("mine")],
      [`?counsellorIds=${users.counsellor.id},${users.otherCounsellor.id}`, ids("mine", "cancelled", "others")],
      [`?sources=source:${youtube}`, ids("mine")],
      ["?search=FATHER%20others", ids("others")],
      // 19:00 UTC on the 19th is the 20th in India.
      ["?registeredFrom=2026-07-20&registeredTo=2026-07-20", ids("mine")],
      ["?registeredTo=2026-07-19", ids("cancelled", "others", "direct")],
    ];
    for (const [query, expected] of cases) assert.deepEqual(await listed("admin", `/students${query}`), expected, query);
    const sorted = (await call("admin", "GET", "/students?sort=registeredAt&order=asc&pageSize=2&page=2")).json;
    assert.deepEqual(sorted.data.map(({ studentId }: any) => studentId), [students.cancelled, students.mine]);
    assert.deepEqual(sorted.meta, { page: 2, pageSize: 2, total: 4, totalPages: 2 });
    assert.equal(sorted.data[1].college, "Samara University, Kazan University");
    assert.equal(sorted.data[1].source, "Youtube Ishita");
    const names = async (query: string) => (await call("admin", "GET", `/students?${query}`)).json.data.map(({ fullName }: any) => fullName.replace("Student ", ""));
    assert.deepEqual((await names("sort=college&order=desc")).slice(0, 2), ["mine", "others"]);
    assert.deepEqual((await names("sort=country&order=asc")).slice(0, 2), ["others", "mine"]);
    for (const sort of ["leadId", "source", "counsellor", "branch", "registrationId", "fullName", "fatherName", "totalFee", "feeStatus", "unknown"])
      assert.equal((await names(`sort=${sort}&order=desc`)).length, 4, sort);
    assert.equal((await call("admin", "GET", "/students?feeStatus=SCHOLARSHIP")).status, 400);
  });

  await t.test("a repeated or simultaneous submission saves the fee once", async () => {
    const body = fee("90000", null, { note: "Agreed" });
    const twice = await Promise.all([call("counsellor", "PUT", `/students/${students.mine}/fee`, body), call("counsellor", "PUT", `/students/${students.mine}/fee`, body)]);
    assert.deepEqual(twice.map(({ status }) => status), [200, 200], JSON.stringify(twice));
    assert.deepEqual((await entries(students.mine)).map(({ type, amount, createdById }) => [type, Number(amount), createdById]), [["FEE", 90000, users.counsellor.id]]);
    // Two people open the form at the same time and enter different fees.
    const race = await Promise.all([call("admin", "PUT", `/students/${students.others}/fee`, fee("50000", null)), call("admin", "PUT", `/students/${students.others}/fee`, fee("60000", null))]);
    assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
    assert.equal((await entries(students.others)).length, 1);
    const reused = await call("admin", "PUT", `/students/${students.others}/fee`, { ...fee("70000", null), requestId: body.requestId });
    assert.equal(reused.json.error, "REQUEST_ALREADY_USED");
  });

  await t.test("the verified registration payment is part of the total and is counted once", async () => {
    const { data } = (await call("admin", "GET", `/students/${students.mine}/fee`)).json;
    assert.deepEqual(data, { totalFee: "90000", registration: "10000", paid: "0", concession: "0", dues: "80000", chequesPending: "0" });
    assert.equal((await call("admin", "PUT", `/students/${students.mine}/fee`, fee("9999.99", "90000"))).status, 409, "below the money received");
    assert.equal((await call("admin", "PUT", `/students/${students.mine}/fee`, fee("85000.50", "80000"))).status, 409, "someone else changed it");
    const lowered = await call("admin", "PUT", `/students/${students.mine}/fee`, fee("85000.50", "90000"));
    assert.equal(lowered.json.data.dues, "75000.5");
    assert.deepEqual((await entries(students.mine)).map(({ amount }) => Number(amount)), [90000, -4999.5]);
    const audit = (await inOrg(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, recordId: students.mine, action: "consultancy.fee_changed" } }))) as any[];
    assert.deepEqual(audit.map(({ actorUserId, metadata }) => [actorUserId, metadata]), [[users.admin.id, { from: "90000.00", to: "85000.50" }]]);
  });

  await t.test("wrong amounts, extra fields and cancelled students are refused", async () => {
    for (const body of [fee("0", null), fee("-5", null), fee("10.123", null), fee("1e5", null), fee("999999999", null), { ...fee("100", null), organizationId: orgB }, { totalFee: "100", currentTotalFee: null }])
      assert.equal((await call("admin", "PUT", `/students/${students.direct}/fee`, body)).status, 400, JSON.stringify(body));
    assert.equal((await call("admin", "PUT", `/students/${students.cancelled}/fee`, fee("90000", null))).status, 409);
    assert.equal((await entries(students.direct)).length + (await entries(students.cancelled)).length, 0);
  });

  await t.test("the three status cards add up to the total and follow the filters", async () => {
    assert.deepEqual((await call("admin", "GET", "/students/summary")).json.data, { total: 4, added: 2, pending: 1, cancelled: 1 });
    assert.deepEqual((await call("admin", "GET", `/students/summary?branchIds=${branches[0]}&feeStatus=ADDED`)).json.data, { total: 2, added: 1, pending: 0, cancelled: 1 });
  });

  await t.test("remarks keep their author and are counted in the list", async () => {
    assert.equal((await call("counsellor", "POST", `/students/${students.mine}/remarks`, { remark: "  Will pay next week  " })).status, 201);
    assert.equal((await call("counsellor", "POST", `/students/${students.mine}/remarks`, { remark: "   " })).status, 400);
    const { data } = (await call("admin", "GET", `/students/${students.mine}/remarks`)).json;
    assert.deepEqual(data.map(({ remark, author }: any) => [remark, author]), [["Will pay next week", "counsellor"]]);
    const rows = (await call("admin", "GET", "/students")).json.data;
    assert.equal(rows.find(({ studentId }: any) => studentId === students.mine).remarkCount, 1);
  });
});

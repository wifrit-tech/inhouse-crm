import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { allow, branches, call, fee, ids, inOrg, listed, orgA, orgB, request, students, users, type Who } from "./consultancy-test-setup.js";
import { indiaToday } from "./fees.js";

type Name = keyof typeof students;
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("test image")]);
const path = (name: Name, rest: string) => `/students/${students[name]}/${rest}`;
const cancel = (who: Who, name: Name, body: unknown = { reason: "Changed plans" }) => call(who, "POST", `/api/organization/students/${students[name]}/cancel-registration`, body);
const restore = (who: Who, name: Name) => call(who, "POST", `/api/organization/students/${students[name]}/restore-registration`);
const data = async (route: string, who: Who = "admin") => {
  const { status, json } = await call(who, "GET", route);
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
const refused = ({ status, json }: Awaited<ReturnType<typeof call>>, expected: number, code: string) =>
  assert.deepEqual([status, json?.error], [expected, code], JSON.stringify(json));
const rowOf = async (route: string, name: Name) => (await data(route)).find(({ studentId }: any) => studentId === students[name]);
const sum = (rows: any[], key: string) => rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);

test("Cancelled Students", async (t) => {
  useFakeCloudinary(t);
  const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Main" })).json.data.id;
  const pay = async (name: Name, amount: string, restAsConcession = false, files = 0) => {
    const { dues } = (await data(path(name, "payment-form"))).fee;
    const form = new FormData();
    for (const [key, value] of Object.entries({ paidOn: indiaToday(), amount, ledgerId, mode: "CASH", currentDues: dues ?? "0", requestId: randomUUID(), restAsConcession: String(restAsConcession) })) form.append(key, value);
    for (let i = 0; i < files; i += 1) form.append("files", new File([new Uint8Array(PNG)], "slip.png"));
    return call("admin", "POST", path(name, "payments"), form);
  };
  // mine: 90,000 in total, 10,000 registration and 30,000 paid. others: 50,000, of which 20,000 paid and 30,000 conceded.
  for (const [name, total] of [["mine", "90000"], ["others", "50000"]] as const) assert.equal((await call("admin", "PUT", path(name, "fee"), fee(total, null))).status, 200);
  const payment = await pay("mine", "30000", false, 1);
  assert.equal(payment.status, 201, JSON.stringify(payment.json));
  const file = path("mine", `payments/${payment.json.data.entryId}/files/0`);
  assert.equal((await pay("others", "20000", true)).status, 201);
  const pages = ["/cancelled", "/cancelled/summary", "/export/cancelled?format=csv"];

  await t.test("the page needs its own permission, an INTERNAL workspace and the same organization", async () => {
    await allow("accounts", ["consultancy:students", "consultancy:receivables", "consultancy:export"]);
    await allow("officer", CONSULTANCY_PERMISSIONS);
    for (const who of ["accounts", "counsellor", "officer", "student"] as const)
      for (const page of pages) assert.equal((await call(who, "GET", page)).status, 403, `${who} ${page}`);
    for (const page of pages) {
      assert.equal((await request("admin", "GET", page)).status, 200, page);
      assert.equal((await call("admin", "GET", page, undefined, { "x-test-workspace": "SAAS" })).status, 403, page);
    }
    assert.deepEqual(await listed("foreignAdmin", "/cancelled"), []);
    assert.equal((await call("admin", "GET", `/cancelled?organizationId=${orgB}`)).status, 400);
  });

  await t.test("a student cancelled without any fee has nothing paid and no dues", async () => {
    const { totalFee, paid, concession, dues, feeStatus, cancelReason, cancelledBy } = await rowOf("/cancelled", "cancelled");
    assert.deepEqual([totalFee, paid, concession, dues, feeStatus, cancelReason, cancelledBy], [null, "0", "0", null, "UNPAID", "Changed mind", "admin"]);
  });

  await t.test("a counsellor cannot cancel a student who has paid, even when asking to confirm", async () => {
    await allow("counsellor", ["students:write"]);
    await allow("otherCounsellor", ["students:write"]);
    refused(await cancel("counsellor", "mine", { reason: "x", confirmPaid: true }), 409, "VERIFIED_REGISTRATION_PAYMENT");
    refused(await cancel("otherCounsellor", "others", { reason: "x", confirmPaid: true }), 409, "CONSULTANCY_FEE_PAID");
    refused(await cancel("counsellor", "others", { reason: "x", confirmPaid: true }), 404, "NOT_FOUND");
    refused(await cancel("accounts", "mine", { reason: "x", confirmPaid: true }), 403, "FORBIDDEN");
    refused(await cancel("foreignAdmin", "mine", { reason: "x", confirmPaid: true }), 404, "NOT_FOUND");
    assert.deepEqual(await listed("admin", "/cancelled"), ids("cancelled"));
  });

  await t.test("the admin needs a reason and must confirm the amount shown", async () => {
    refused(await cancel("admin", "mine", { reason: "  ", confirmPaid: true }), 400, "VALIDATION_ERROR");
    refused(await cancel("admin", "mine", { reason: "x", confirmPaid: "yes" }), 400, "VALIDATION_ERROR");
    const first = await cancel("admin", "mine");
    refused(first, 409, "CONFIRM_PAID_CANCELLATION");
    assert.match(first.json.message, /₹40,000\./);
    assert.deepEqual(await listed("admin", "/cancelled"), ids("cancelled"), "nothing is cancelled before confirming");
  });

  await t.test("cancelling keeps every payment and closes the student's login", async () => {
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: students.mine }, data: { userId: users.student.id } }));
    const before = await inOrg<any[]>(orgA, (tx) => Promise.all([tx.payment.findMany({ where: { organizationId: orgA }, orderBy: { id: "asc" } }), tx.consultancyEntry.findMany({ where: { organizationId: orgA }, orderBy: { id: "asc" } })]));
    // Two clicks at once cancel it once.
    const twice = await Promise.all([1, 2].map(() => cancel("admin", "mine", { reason: "  Joined another college  ", confirmPaid: true })));
    assert.deepEqual(twice.map(({ status }) => status).sort(), [200, 409]);
    const after = await inOrg<any[]>(orgA, (tx) => Promise.all([tx.payment.findMany({ where: { organizationId: orgA }, orderBy: { id: "asc" } }), tx.consultancyEntry.findMany({ where: { organizationId: orgA }, orderBy: { id: "asc" } })]));
    assert.deepEqual(after, before);
    const account = await inOrg<any>(orgA, (tx) => tx.user.findFirst({ where: { id: users.student.id } }));
    assert.equal(account.status, "DISABLED");
    const audits = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, recordId: students.mine, action: "student.registration_cancelled" } }));
    assert.equal(audits.length, 1);
    assert.deepEqual([audits[0].actorUserId, audits[0].metadata.paid, audits[0].metadata.concession, audits[0].metadata.dues], [users.admin.id, "40000.00", "0.00", "50000.00"]);
  });

  await t.test("the list shows who cancelled, why, and the amounts, latest first", async () => {
    const { totalFee, paid, concession, dues, feeStatus, cancelReason, cancelledBy, cancelledAt } = await rowOf("/cancelled", "mine");
    assert.deepEqual([totalFee, paid, concession, dues, feeStatus, cancelReason, cancelledBy], ["90000", "40000", "0", "50000", "PAID", "Joined another college", "admin"]);
    assert.ok(Date.now() - Date.parse(cancelledAt) < 60_000);
    const order = async (query = "") => (await data(`/cancelled${query}`)).map(({ studentId }: any) => studentId);
    assert.deepEqual(await order(), [students.mine, students.cancelled]);
    assert.deepEqual(await order("?sort=cancelledAt&order=asc"), [students.cancelled, students.mine]);
    for (const sort of ["paid", "dues", "concession", "totalFee"]) assert.equal((await order(`?sort=${sort}&order=desc`)).length, 2, sort);
    assert.deepEqual(await order("?sort=dues&order=asc"), [students.mine, students.cancelled], "empty dues come last");
    assert.equal((await order("?sort=cancelledBy")).length, 2);
  });

  await t.test("filters, cards, pages and export", async () => {
    for (const [query, expected] of [["?feeStatus=PAID", ids("mine")], ["?feeStatus=UNPAID", ids("cancelled")], ["?search=student%20MINE", ids("mine")], [`?branchIds=${branches[1]}`, []], [`?counsellorIds=${users.counsellor.id}`, ids("mine", "cancelled")], ["?countries=Russia", ids("mine")], ["?registeredTo=2026-07-19", ids("cancelled")]] as const)
      assert.deepEqual(await listed("admin", `/cancelled${query}`), expected, query);
    const cards = { total: 2, paid: 1, unpaid: 1, receivedAmount: "40000", duesAmount: "50000" };
    assert.deepEqual(await data("/cancelled/summary"), cards);
    assert.deepEqual(await data("/cancelled/summary?feeStatus=UNPAID"), cards);
    assert.equal((await data("/cancelled/summary?countries=Russia")).total, 1);
    assert.equal((await call("admin", "GET", "/cancelled?feeStatus=DUES")).status, 400, "a status of another list");
    const page = (await call("admin", "GET", "/cancelled?pageSize=1&page=2")).json;
    assert.deepEqual([page.data[0].studentId, page.meta.total], [students.cancelled, 2]);
    const csv = await (await request("admin", "GET", "/export/cancelled?format=csv&columns=fullName,paid,concession,dues,cancelReason,cancelledBy")).text();
    assert.match(csv, /Student mine\D+40000\D+0\D+50000\D+Joined another college\W+admin/);
    assert.ok(!csv.includes("Student others"), csv);
  });

  await t.test("no fee can be collected or changed, and the statement, files and receipt data stay", async () => {
    refused(await pay("mine", "1000"), 409, "REGISTRATION_CANCELLED");
    refused(await call("admin", "PUT", path("mine", "fee"), fee("95000", "90000")), 409, "REGISTRATION_CANCELLED");
    refused(await call("admin", "POST", path("mine", `entries/${payment.json.data.entryId}/reversal`), { reason: "x", requestId: randomUUID() }), 409, "REGISTRATION_CANCELLED");
    refused(await call("counsellor", "POST", `/api/organization/students/${students.mine}/payment-links`, { amount: 5000 }), 409, "REGISTRATION_CANCELLED");
    const { student, lines } = await data(path("mine", "statement"));
    assert.equal(student.isCancelled, true);
    assert.deepEqual(lines.filter(({ debit }: any) => debit).map(({ debit, transNo }: any) => [debit, transNo]), [["10000", null], ["30000", payment.json.data.receiptNo]]);
    assert.equal((await request("admin", "GET", file)).status, 200);
    assert.equal(await rowOf("/receivables", "mine"), undefined, "not receivable any more");
  });

  await t.test("this page alone opens the statement of a cancelled student only", async () => {
    await inOrg(orgA, (tx) => tx.userPermission.deleteMany({ where: { organizationId: orgA, userId: { in: [users.accounts.id, users.counsellor.id] } } }));
    await allow("accounts", ["consultancy:cancelled"]);
    assert.deepEqual(await listed("accounts", "/cancelled"), ids("mine", "cancelled"));
    assert.equal((await call("accounts", "GET", "/reference-data")).status, 200);
    assert.equal((await call("accounts", "GET", "/export/cancelled?format=csv")).status, 403);
    for (const route of [path("mine", "statement"), file, path("mine", "photo")]) assert.equal((await call("accounts", "GET", route)).status, 403, route);
    await allow("accounts", ["consultancy:statement", "consultancy:collect", "consultancy:reverse"]);
    for (const route of [path("mine", "statement"), file]) assert.equal((await request("accounts", "GET", route)).status, 200, route);
    for (const rest of ["statement", "photo"]) assert.equal((await call("accounts", "GET", path("others", rest))).status, 404, "an active student");
    assert.equal((await call("accounts", "GET", path("mine", "payment-form"))).status, 403, "collecting still needs Fees Receivable");
    await allow("accounts", ["consultancy:receivables"]);
    assert.equal((await call("accounts", "GET", path("others", "statement"))).status, 200);
  });

  await t.test("a counsellor sees only their own cancelled students", async () => {
    await allow("counsellor", ["consultancy:cancelled", "consultancy:statement", "consultancy:export"]);
    await allow("otherCounsellor", ["consultancy:cancelled", "consultancy:statement"]);
    assert.deepEqual(await listed("counsellor", "/cancelled"), ids("mine", "cancelled"));
    assert.deepEqual(await listed("otherCounsellor", "/cancelled"), []);
    assert.equal((await data("/cancelled/summary", "otherCounsellor")).total, 0);
    assert.equal((await call("counsellor", "GET", path("mine", "statement"))).status, 200);
    assert.equal((await call("otherCounsellor", "GET", path("mine", "statement"))).status, 404);
    assert.equal((await call("otherCounsellor", "GET", file)).status, 404);
  });

  await t.test("the totals agree on every page", async () => {
    const [all, due, gone] = await Promise.all(["/students", "/receivables", "/cancelled"].map((page) => data(page)));
    const [allCards, dueCards, goneCards] = await Promise.all(["/students/summary", "/receivables/summary", "/cancelled/summary"].map((page) => data(page)));
    assert.deepEqual([allCards.total, allCards.added, allCards.cancelled], [all.length, due.length, gone.length]);
    assert.equal(allCards.total, allCards.added + allCards.pending + allCards.cancelled);
    assert.deepEqual([dueCards.total, goneCards.total], [due.length, gone.length]);
    assert.deepEqual([dueCards.totalFees, dueCards.receivedAmount, dueCards.duesAmount].map(Number), [sum(due, "totalFee"), sum(due, "paid"), sum(due, "dues")]);
    assert.deepEqual([goneCards.receivedAmount, goneCards.duesAmount].map(Number), [sum(gone, "paid"), sum(gone, "dues")]);
    for (const row of [...due, ...gone]) {
      const statement = await data(`/students/${row.studentId}/statement`), received = Number(statement.lines.at(-1)?.balance ?? 0);
      const form = (await data(`/students/${row.studentId}/payment-form`)).fee, edit = await data(`/students/${row.studentId}/fee`);
      assert.deepEqual(form, statement.fee, row.fullName);
      assert.deepEqual(edit, statement.fee, row.fullName);
      assert.deepEqual([row.totalFee, Number(row.paid), Number(row.concession), row.dues], [statement.fee.totalFee, received, Number(statement.fee.concession), statement.fee.dues], row.fullName);
      assert.equal(received, Number(statement.fee.registration) + Number(statement.fee.paid), row.fullName);
      if (row.totalFee) assert.equal(Number(row.paid) + Number(row.concession) + Number(row.dues), Number(row.totalFee), row.fullName);
      assert.equal(all.find(({ studentId }: any) => studentId === row.studentId).totalFee, row.totalFee, row.fullName);
    }
  });

  await t.test("restoring puts the student back with the same amounts", async () => {
    assert.equal((await restore("counsellor", "mine")).status, 403);
    assert.equal((await restore("admin", "mine")).status, 200);
    assert.deepEqual(await listed("admin", "/cancelled"), ids("cancelled"));
    const { paid, dues } = await rowOf("/receivables", "mine");
    assert.deepEqual([paid, dues], ["40000", "50000"]);
    assert.equal((await pay("mine", "1000")).status, 201);
  });
});

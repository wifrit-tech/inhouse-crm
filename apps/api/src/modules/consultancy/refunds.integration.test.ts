import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { allow, call, fee, inOrg, orgA, orgB, paymentBody, request, students, users, type Who } from "./consultancy-test-setup.js";

const MINE = "/api/student/me/payments", CASE = `/refunds/students/${students.mine}`;
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("refund proof")]);
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
type Answer = Awaited<ReturnType<typeof call>>;
const refused = ({ status, json }: Answer, code: string, expected = 409) => assert.deepEqual([status, json?.error], [expected, code], JSON.stringify(json));
const ok = ({ status, json }: Answer) => { assert.equal(status, 200, JSON.stringify(json)); return json.data; };
let attemptNo = 50;
const pay = (amount: number, extra: Record<string, unknown> = {}) => inOrg<{ id: string }>(orgA, (tx) => tx.payment.create({
  data: { organizationId: orgA, studentId: students.mine, stage: "REGISTRATION", amount, utr: randomUUID(), proofFileKey: "", attemptNo: (attemptNo += 1), status: "VERIFIED", ...extra },
}));
const openCase = async (who: Who = "admin") => ok(await call(who, "GET", CASE));
const decide = async (decision: string, extra: Record<string, unknown> = {}, who: Who = "admin") => {
  const now = (await call("admin", "GET", CASE)).json.data;
  return call(who, "PUT", `${CASE}/decision`, { decision, remark: "Checked", amount: String(now.unsettled), currentDecisionId: now.current?.id ?? null, confirmed: true, ...extra });
};
const form = (fields: Record<string, string> = {}, file: File | null = new File([new Uint8Array(PNG)], "refund.png")) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ amount: "6254", paidOn: today(), utr: randomUUID(), note: "Sent by NEFT", ...fields })) data.set(key, value);
  if (file) data.set("file", file);
  return data;
};
const record = (id: string, fields?: Record<string, string>, who: Who = "accounts", file?: File | null) => call(who, "POST", `/refunds/${id}/paid`, form(fields, file));
const statuses = async (who: Who, query = "") => ok(await call(who, "GET", `/refunds${query}`)).map((row: any) => [row.studentId === students.mine ? "mine" : row.studentId === students.others ? "others" : "?", row.status, row.amount]);
const stored = () => inOrg<any[]>(orgA, (tx) => tx.studentRefund.findMany({ where: { organizationId: orgA }, orderBy: { decidedAt: "asc" } }));
const notices = (type: string) => inOrg<any[]>(orgA, (tx) => tx.notification.findMany({ where: { organizationId: orgA, type }, orderBy: { createdAt: "asc" } }));
const told = async (type: string) => {
  const names = new Map(Object.entries(users).map(([name, { id }]) => [id, name]));
  return (await notices(type)).map(({ userId }) => names.get(userId)).sort();
};
/** The registration money and the dues of the student portal, Fees Receivable, the Statement and Refunds. They must be equal. */
const everywhere = async () => {
  const portal = ok(await call("student", "GET", MINE)), statement = ok(await call("admin", "GET", `/students/${students.mine}/statement`));
  const row = ok(await call("admin", "GET", "/receivables")).find(({ studentId }: any) => studentId === students.mine), refund = await openCase();
  const paid = [portal.registration.paid, portal.fullFee.registration, Number(statement.fee.registration), Number(row.registration), refund.registration.paid];
  const dues = [portal.fullFee.remaining, Number(statement.fee.dues), Number(row.dues), refund.dueNow];
  const received = [Number(statement.lines.at(-1).balance), Number(row.paid)];
  for (const values of [paid, dues, received]) assert.equal(new Set(values).size, 1, JSON.stringify({ paid, dues, received }));
  return { paid: paid[0], dues: dues[0], received: received[0] };
};

test("Refunds", async (t) => {
  useFakeCloudinary(t);
  await inOrg(orgA, async (tx) => {
    await tx.student.update({ where: { id: students.mine }, data: { userId: users.student.id } });
    for (const code of ["VERIFIED", "REJECTED"]) await tx.lookupValue.create({ data: { organizationId: orgA, category: "payment.verification_decision", code, label: code } });
  });
  await allow("accounts", ["payments:write"]);
  // The setup has 10,000 with a proof. With this online payment it is the case of 26,254.
  const online = await pay(16_254);
  ok(await call("admin", "PUT", `/students/${students.mine}/fee`, fee("200000", null)));
  const ledger = await inOrg<{ id: string }>(orgA, (tx) => tx.consultancyLedger.create({ data: { organizationId: orgA, name: "Bank" } }));
  const saved = await call("admin", "POST", `/students/${students.mine}/payments`, paymentBody({ ledgerId: ledger.id, amount: "170000", currentDues: "173746" }));
  assert.equal(saved.status, 201, JSON.stringify(saved.json));

  await t.test("a student who paid above the fee is listed by themselves, with what is due now and after a refund", async () => {
    await pay(23_000, { studentId: students.others });
    await pay(20_000, { studentId: students.direct });
    await pay(50_000, { studentId: students.cancelled });
    const rows = ok(await call("accounts", "GET", "/refunds"));
    assert.deepEqual(rows.map((row: any) => [row.fullName, row.status, row.registrationReceived, row.totalFee, row.amount, row.dueNow, row.dueAfterRefund]), [
      ["Student mine", "PENDING_DECISION", 26_254, 200_000, 6_254, 3_746, 10_000],
      ["Student others", "PENDING_DECISION", 23_000, null, 3_000, null, null],
    ], "20,000 has no extra, and a cancelled student stays out");
    assert.deepEqual(ok(await call("accounts", "GET", "/refunds/summary")), { pendingDecision: { count: 2, amount: 9_254 }, approved: { count: 0, amount: 0 }, refunded: { count: 0, amount: 0 }, kept: { count: 0, amount: 0 } });
    assert.deepEqual([await statuses("admin", "?search=student%20OTHERS"), await statuses("admin", "?status=REFUNDED"), await statuses("admin", "?pageSize=1&page=2"), await statuses("admin", "?search=%25")],
      [[["others", "PENDING_DECISION", 3_000]], [], [["others", "PENDING_DECISION", 3_000]], []]);
    const one = await openCase("accounts");
    assert.deepEqual([one.payments.map(({ amount, hasFile }: any) => [amount, hasFile]), one.canDecide, one.canRecord], [[[10_000, true], [16_254, false]], false, false]);
    assert.equal(JSON.stringify([rows, one]).includes("proofFileKey"), false);
    assert.equal((await call("accounts", "GET", `${CASE}/payments/${online.id}/file`)).status, 404, "an online payment has no file");
    assert.equal((await call("accounts", "GET", `/refunds/students/${students.cancelled}`)).status, 404);
  });

  await t.test("each person can do only their own part", async () => {
    const body = { decision: "KEEP", remark: "x", amount: "6254", currentDecisionId: null };
    for (const who of ["officer", "student", "counsellor", "foreignAdmin"] as const) {
      const results = [await call(who, "GET", "/refunds"), await call(who, "GET", CASE), await call(who, "PUT", `${CASE}/decision`, body), await record(randomUUID(), {}, who)];
      // The other organization's Admin opens an empty list of their own.
      assert.deepEqual(results.map(({ status }) => status), who === "foreignAdmin" ? [200, 404, 404, 403] : [403, 403, 403, 403], who);
    }
    assert.deepEqual(ok(await call("foreignAdmin", "GET", "/refunds")), []);
    assert.equal((await call("accounts", "PUT", `${CASE}/decision`, body)).status, 403, "Accounts does not decide");
    await allow("officer", ["payments:write"]);
    assert.equal((await call("officer", "GET", "/refunds")).status, 403, "Admission staff never");
    await allow("otherCounsellor", ["payments:write"]);
    assert.deepEqual(await statuses("otherCounsellor"), [["others", "PENDING_DECISION", 3_000]]);
    assert.equal((await call("otherCounsellor", "GET", CASE)).status, 404);
    assert.equal((await stored()).length, 0);
  });

  await t.test("the Admin decides with a remark, sees what will be due before a refund, and may change it", async () => {
    for (const body of [{ remark: " " }, { decision: "OTHER" }, { amount: "-1" }, { organizationId: "x" }]) assert.equal((await decide("REFUND", body)).status, 400, JSON.stringify(body));
    const unconfirmed = await decide("REFUND", { confirmed: false });
    refused(unconfirmed, "CONFIRM_REFUND");
    assert.match(unconfirmed.json.message, /₹3,746 of the full fee is due now.*₹10,000 will be due/);
    refused(await decide("KEEP", { amount: "6000" }), "EXTRA_CHANGED");
    refused(await decide("KEEP", { currentDecisionId: randomUUID() }), "DECISION_CHANGED");
    assert.equal((await stored()).length, 0);

    const keep = { decision: "KEEP", remark: "Use it for the fee", amount: "6254", currentDecisionId: null };
    const twice = await Promise.all([1, 2, 3].map(() => call("admin", "PUT", `${CASE}/decision`, keep)));
    assert.deepEqual([twice.map(({ status }) => status), (await stored()).length], [[200, 200, 200], 1], "a double click saves once");
    assert.deepEqual([(await openCase()).current.status, (await openCase()).current.notePending], ["KEPT", true]);
    refused(await call("admin", "PUT", `${CASE}/decision`, { ...keep, decision: "REFUND", confirmed: true }), "DECISION_CHANGED");
    const before = await everywhere();
    const changed = ok(await decide("REFUND", { remark: "The student asked for it" }));
    assert.deepEqual([changed.current.status, changed.current.amount, changed.history.map(({ decision, replacedAt, remark }: any) => [decision, Boolean(replacedAt), remark])],
      ["APPROVED", 6_254, [["REFUND", false, "The student asked for it"], ["KEEP", true, "Use it for the fee"]]], "the first decision stays in the history");
    assert.deepEqual(await everywhere(), before, "a decision alone moves no money");
    assert.deepEqual(await told("refund.decided"), ["accounts", "accounts"]);
  });

  await t.test("Accounts records the refund once, and never more than the extra amount", async () => {
    const { id } = (await openCase("accounts")).current, [replaced] = await stored();
    const received = (await inOrg<any>(orgA, (tx) => tx.payment.findUnique({ where: { id: online.id } }))).utr;
    assert.equal((await record(id, {}, "admin")).status, 403, "the Admin decides and does not record");
    assert.equal((await record(id, {}, "otherCounsellor")).status, 404, "another counsellor's student");
    refused(await record(id, { amount: "6254.01" }), "ABOVE_EXTRA_AMOUNT");
    refused(await record(id, { utr: received.toUpperCase() }), "UTR_ALREADY_USED");
    for (const fields of [{ amount: "0" }, { paidOn: "2999-01-01" }, { paidOn: "" }, { utr: " " }, { note: " " }]) assert.equal((await record(id, fields as any)).status, 400, JSON.stringify(fields));
    assert.ok((await record(id, {}, "accounts", null)).status >= 400, "a refund needs its proof");
    assert.equal((await record(replaced.id)).status, 404, "a Keep decision is not a refund");
    assert.equal((await call("accounts", "POST", `/refunds/${id}/kept`, { note: "x" })).status, 404);
    assert.deepEqual(await everywhere(), { paid: 26_254, dues: 3_746, received: 196_254 });

    const same = { utr: `REFUND-${orgA}`, amount: "6254", note: "Sent by NEFT" };
    const results = await Promise.all([1, 2, 3].map(() => record(id, same)));
    assert.deepEqual(results.map(({ status }) => status), [200, 200, 200], JSON.stringify(results.map(({ json }) => json.message)));
    refused(await record(id, { ...same, utr: "ANOTHER" }), "ALREADY_RECORDED");
    assert.equal((await stored()).filter(({ recordedAt }) => recordedAt).length, 1);
    assert.deepEqual(await everywhere(), { paid: 20_000, dues: 10_000, received: 190_000 }, "the same amounts on every screen");
    const verified = await inOrg<any[]>(orgA, (tx) => tx.payment.findMany({ where: { organizationId: orgA, studentId: students.mine, status: "VERIFIED" } }));
    assert.equal(verified.reduce((sum, row) => sum + Number(row.amountPaid ?? row.amount), 0), 26_254, "the original payments stay");
    assert.deepEqual([await told("refund.paid"), (await notices("refund.paid")).every(({ payload }) => !payload.message.includes(same.utr) && !payload.message.includes("NEFT"))], [["accounts", "admin", "counsellor", "student"], true]);
    refused(await decide("REFUND", { currentDecisionId: null }), "NO_EXTRA_AMOUNT");
    assert.deepEqual(await statuses("accounts", "?status=REFUNDED"), [["mine", "REFUNDED", 6_254]]);
  });

  await t.test("the Statement has the refund as its own line with its proof", async () => {
    const { lines } = ok(await call("admin", "GET", `/students/${students.mine}/statement`)), line = lines.find(({ type }: any) => type === "REFUND");
    assert.deepEqual([line.debit, line.credit, line.utr, line.narration, line.createdBy, line.canBeReversed], [null, "6254", `REFUND-${orgA}`, "Sent by NEFT", "accounts", false]);
    for (const path of [`/students/${students.mine}/payments/${line.id}/files/0`, `/refunds/${line.id}/file`]) {
      const file = await request("admin", "GET", path);
      assert.deepEqual([file.status, file.headers.get("content-type")], [200, "image/png"], path);
    }
    assert.equal((await call("admin", "GET", `/students/${students.others}/payments/${line.id}/files/0`)).status, 404);
    assert.equal((await call("otherCounsellor", "GET", `/refunds/${line.id}/file`)).status, 404);
  });

  await t.test("the student sees the status and the proof, but no remark, note or name", async () => {
    const data = ok(await call("student", "GET", MINE)), [refund] = data.refunds;
    assert.deepEqual([data.refunds.length, refund.status, refund.amount, refund.date, refund.reference, data.registration.excess, data.registration.refunded], [1, "REFUNDED", 6_254, today(), `REFUND-${orgA}`, 0, 6_254]);
    const file = await request("student", "GET", refund.file);
    assert.deepEqual([file.status, Buffer.from(await file.arrayBuffer()).equals(PNG)], [200, true]);
    const updates = ok(await call("student", "GET", "/api/student/me/updates"));
    assert.match(JSON.stringify(updates), /Extra amount refunded/);
    for (const secret of ["The student asked for it", "Use it for the fee", "Sent by NEFT", "fileKey"]) assert.equal(JSON.stringify([data, updates]).includes(secret), false, secret);
    const [foreign] = await inOrg<any[]>(orgA, async (tx) => [await tx.studentRefund.create({ data: { organizationId: orgA, studentId: students.others, decision: "REFUND", extraAmount: 3_000, remark: "x", decidedById: users.admin.id } })]);
    assert.equal((await call("student", "GET", `${MINE}/refunds/${foreign.id}/proof`)).status, 404, "another student's refund");
  });

  await t.test("a refund's own UTR cannot come back as a payment", async () => {
    const utr = `refund-${orgA}`;
    refused(await call("admin", "POST", `/students/${students.mine}/payments`, paymentBody({ mode: "UPI", utr, amount: "100", currentDues: "10000", ledgerId: ledger.id })), "UTR_ALREADY_USED");
    const waiting = await pay(100, { status: "PENDING", proofFileKey: "x", utr });
    refused(await call("accounts", "PATCH", `/receipts/${waiting.id}`, { decision: "VERIFIED", amountPaid: "100", utr, moneyArrived: true, reason: "x" }), "FORBIDDEN", 403);
    await allow("accounts", ["payments:verify"]);
    assert.match(ok(await call("accounts", "GET", `/receipts/${waiting.id}`)).utrWarning, /belongs to a refund/);
    refused(await call("accounts", "PATCH", `/receipts/${waiting.id}`, { decision: "VERIFIED", amountPaid: "100", utr, moneyArrived: true, reason: "x" }), "UTR_ALREADY_USED");
    await inOrg(orgA, (tx) => tx.payment.update({ where: { id: waiting.id }, data: { status: "REJECTED" } }));
  });

  await t.test("later extra money is a new case, a part refund leaves the rest open, and Keep changes no total", async () => {
    await pay(1_000);
    let current = ok(await decide("REFUND")).current;
    assert.deepEqual([current.status, current.amount], ["APPROVED", 1_000]);
    await pay(500);
    current = (await openCase()).current;
    assert.deepEqual([current.amount, current.addedSince], [1_000, 500], "an approval does not grow by itself");
    assert.deepEqual(ok(await call("student", "GET", MINE)).refunds.map(({ status, amount }: any) => [status, amount]), [["PENDING_DECISION", 500], ["APPROVED", 1_000], ["REFUNDED", 6_254]]);
    refused(await record(current.id, { amount: "1500" }), "ABOVE_EXTRA_AMOUNT");
    ok(await record(current.id, { amount: "400" }));
    assert.deepEqual([(await openCase()).current.status, (await openCase()).unsettled], ["PENDING_DECISION", 1_100]);

    const before = await everywhere(), kept = ok(await decide("KEEP")).current;
    assert.equal((await call("accounts", "POST", `/refunds/${kept.id}/kept`, { note: " " })).status, 400);
    const results = await Promise.all([1, 2].map(() => call("accounts", "POST", `/refunds/${kept.id}/kept`, { note: "Counted in the fee" })));
    assert.deepEqual(results.map(({ status }) => status), [200, 200]);
    assert.deepEqual([await everywhere(), (await openCase()).current, (await openCase()).unsettled], [before, null, 0]);
    assert.deepEqual((await statuses("accounts", "?search=mine")).map(([, status, amount]: any) => [status, amount]), [["KEPT", 1_100], ["REFUNDED", 400], ["REFUNDED", 6_254]]);
    assert.equal(ok(await call("student", "GET", MINE)).registration.excess, 1_100);
  });

  await t.test("when two people act at the same moment, only one of them is saved", async () => {
    const approve = async (studentId: string, decision = "REFUND") => {
      const now = ok(await call("admin", "GET", `/refunds/students/${studentId}`));
      return () => call("admin", "PUT", `/refunds/students/${studentId}/decision`, { decision, remark: "Checked", amount: String(now.unsettled), currentDecisionId: now.current?.id ?? null, confirmed: true });
    };
    const outcome = (results: Answer[]) => results.map(({ status, json }) => (status === 200 ? "saved" : json.error)).sort();
    const recorded = async (studentId: string) => (await stored()).filter((row) => row.studentId === studentId && row.recordedAt);

    // Accounts and the student's counsellor, who both may record, save the same refund.
    const [shared] = (await stored()).filter(({ studentId }) => studentId === students.others), fields = { amount: "100", utr: randomUUID() };
    assert.deepEqual(outcome(await Promise.all([record(shared.id, fields), record(shared.id, fields, "otherCounsellor")])), ["ALREADY_RECORDED", "saved"]);
    assert.equal((await recorded(students.others)).length, 1);
    ok(await (await approve(students.others))());

    // One UTR for the refunds of two students.
    await pay(700);
    await pay(700, { studentId: students.direct });
    const first = ok(await (await approve(students.mine))()).current, second = ok(await (await approve(students.direct))()).current, utr = randomUUID();
    assert.deepEqual(outcome(await Promise.all([record(first.id, { amount: "700", utr }), record(second.id, { amount: "700", utr: utr.toUpperCase() })])), ["UTR_ALREADY_USED", "saved"]);

    // The Admin changes the decision while Accounts records it.
    await pay(900, { studentId: students.direct });
    for (let round = 0; round < 3; round += 1) {
      const { current } = ok(await (await approve(students.direct))()), change = await approve(students.direct, "KEEP"), before = (await recorded(students.direct)).length;
      const [paid, changed] = await Promise.all([record(current.id, { amount: "10" }), change()]);
      assert.equal([paid, changed].filter(({ status }) => status === 200).length, 1, JSON.stringify([paid!.json, changed!.json]));
      assert.equal((await recorded(students.direct)).length, before + (paid!.status === 200 ? 1 : 0));
      assert.ok(["DECISION_CHANGED", "EXTRA_CHANGED"].includes((paid!.status === 200 ? changed : paid)!.json.error));
    }
  });

  await t.test("a cancelled registration is frozen", async () => {
    const [approved] = (await stored()).filter(({ studentId, recordedAt }) => studentId === students.others && !recordedAt);
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: students.others }, data: { cancelledAt: new Date(), cancelReason: "Test", cancelledById: users.admin.id } }));
    assert.equal((await record(approved.id, { amount: "2000" })).status, 404);
    assert.equal((await statuses("accounts", "?search=others")).length, 0);
  });

  await t.test("the database keeps the rules even without the app", async () => {
    const [row] = (await stored()).filter(({ studentId, recordedAt }) => studentId === students.others && !recordedAt), done = { recordedById: users.accounts.id, recordedAt: new Date(), note: "x" };
    const CHECK = /violates check constraint "StudentRefund_/;
    const change = (data: Record<string, unknown>) => inOrg(orgA, (tx) => tx.studentRefund.update({ where: { id: row.id }, data }));
    await assert.rejects(change({ ...done, amount: 3_001, paidOn: new Date(), utr: "A", fileKey: "f" }), CHECK, "more than the extra amount");
    await assert.rejects(change({ ...done, amount: 2_000, paidOn: new Date(), utr: "A" }), CHECK, "no proof");
    await assert.rejects(change({ amount: 100 }), CHECK, "half a record");
    await assert.rejects(inOrg(orgA, (tx) => tx.studentRefund.create({ data: { organizationId: orgA, studentId: students.others, decision: "KEEP", extraAmount: 1, remark: "x", decidedById: users.admin.id } })), { code: "P2002" }, "two open decisions");
    await assert.rejects(change({ ...done, amount: 2_000, paidOn: new Date(), utr: `refund-${orgA}`, fileKey: "f" }), { code: "P2002" }, "a used UTR");
    await assert.rejects(inOrg(orgB, (tx) => tx.studentRefund.create({ data: { organizationId: orgB, studentId: students.others, decision: "KEEP", extraAmount: 1, remark: "x", decidedById: users.foreignAdmin.id } })), { code: "P2003" }, "a student of another organization");
    await assert.rejects(inOrg(orgB, (tx) => tx.studentRefund.create({ data: { organizationId: orgA, studentId: students.direct, decision: "KEEP", extraAmount: 1, remark: "x", decidedById: users.admin.id } })), /row-level security/, "a row for another organization");
    assert.equal(await inOrg<number>(orgB, (tx) => tx.studentRefund.count()), 0, "another organization sees no row");
    await change({ ...done, amount: 2_000, paidOn: new Date(), utr: "A", fileKey: "f" });
  });
});

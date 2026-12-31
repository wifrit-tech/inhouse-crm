import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../lib/prisma.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { withoutReversalReason } from "../student/updates.js";
import { allow, call, fee, inOrg, orgA, paymentBody, request, students, users, type Who } from "./consultancy-test-setup.js";

// Payment decisions can never be deleted, so this one record is counted and not written. Everything else is real.
const decisions: any[] = [];
const originalTransaction = (prisma as any).$transaction;
(prisma as any).$transaction = (run: any, options: any) => typeof run !== "function"
  ? originalTransaction.call(prisma, run, options)
  : originalTransaction.call(prisma, (tx: any) => run(new Proxy(tx, { get: (target, key) => key === "paymentVerification" ? { create: async ({ data }: any) => decisions.push(data) } : target[key] })), options);

const PERMISSION = "consultancy:verify-receipts", MINE = "/api/student/me/payments";
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("receipt")]);
const send = async (amount: string, utr: string = randomUUID()) => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ amount, utr, paidOn: "2026-12-01" })) form.set(key, value);
  form.set("file", new File([new Uint8Array(PNG)], "receipt.png"));
  const { status, json } = await call("student", "POST", `${MINE}/proof`, form);
  assert.equal(status, 201, JSON.stringify(json));
  return json.data.id as string;
};
let attemptNo = 50;
/** A receipt as it is in the database. Older Remaining Fee receipts cannot be sent any more. */
const store = (data: Record<string, unknown>) => inOrg<{ id: string }>(orgA, (tx) => tx.payment.create({
  data: { organizationId: orgA, studentId: students.mine, stage: "REMAINING", amount: 1000, proofFileKey: "old", attemptNo: (attemptNo += 1), status: "PENDING", ...data },
})).then(({ id }) => id);
const stored = (id: string) => inOrg<any>(orgA, (tx) => tx.payment.findUnique({ where: { id } }));
const decide = (who: Who, id: string, body: object) => call(who, "PATCH", `/receipts/${id}`, body);
const verify = (amountPaid: string, utr: string, extra = {}) => ({ decision: "VERIFIED", amountPaid, utr, ...extra });
const refused = ({ status, json }: Awaited<ReturnType<typeof call>>, code: string, expected = 409) => assert.deepEqual([status, json?.error], [expected, code], JSON.stringify(json));
const detail = async (id: string, who: Who = "accounts") => {
  const { status, json } = await call(who, "GET", `/receipts/${id}`);
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
const listed = async (who: Who, query = "") => (await call(who, "GET", `/receipts${query}`)).json.data.map(({ id }: any) => id);
const notices = (paymentId: string) => inOrg<any[]>(orgA, (tx) => tx.notification.findMany({ where: { organizationId: orgA, type: "payment.registration_proof_uploaded", payload: { path: ["paymentId"], equals: paymentId } } }));
const told = async (paymentId: string) => {
  const names = new Map(Object.entries(users).map(([name, { id }]) => [id, name]));
  return (await notices(paymentId)).map(({ userId }) => names.get(userId)).sort();
};
/** Registration money as the student, the Statement and Fees Receivable show it. */
const shownPaid = async () => {
  const student = (await call("student", "GET", MINE)).json.data;
  const statement = (await call("admin", "GET", `/students/${students.mine}/statement`)).json.data;
  const row = (await call("admin", "GET", "/receivables")).json.data.find(({ studentId }: any) => studentId === students.mine);
  const lines = statement.lines.filter(({ type }: any) => type === "REGISTRATION").reduce((sum: number, { amount }: any) => sum + Number(amount), 0);
  return [student.registration.paid, student.fullFee.registration, lines, Number(statement.fee.registration), Number(row.registration)];
};
const equalPaid = async (expected: number) => assert.deepEqual(await shownPaid(), Array(5).fill(expected));

test("Student Receipts", async (t) => {
  useFakeCloudinary(t);
  await inOrg(orgA, async (tx) => {
    await tx.student.update({ where: { id: students.mine }, data: { userId: users.student.id } });
    for (const code of ["VERIFIED", "REJECTED"]) await tx.lookupValue.create({ data: { organizationId: orgA, category: "payment.verification_decision", code, label: code } });
    // The setup has one payment of 10,000 that Accounts approved. It has a proof, so it is listed as verified.
  });
  assert.equal((await call("admin", "PUT", `/students/${students.mine}/fee`, fee("100000", null))).status, 200);

  await t.test("the right people hear of a new receipt", async () => {
    assert.deepEqual(await told(await send("100")), ["accounts", "admin"], "nobody has the permission yet");
    await allow("otherCounsellor", [PERMISSION]);
    await allow("officer", [PERMISSION]);
    assert.deepEqual(await told(await send("100")), ["accounts", "admin"], "a counsellor only hears of their own students, and Admission staff of none");
    await allow("counsellor", [PERMISSION]);
    await allow("accounts", ["payments:verify"]);
    const id = await send("100"), mine = (await notices(id)).find(({ userId }) => userId === users.counsellor.id);
    assert.deepEqual(await told(id), ["accounts", "counsellor"]);
    assert.match(mine.payload.message, /^Student mine sent a receipt for ₹100\. Open Student Receipts/);
  });

  await t.test("the list has every receipt sent without the gateway, for the people who may see it", async () => {
    const old = await store({ amount: 700, utr: "OLD-LIST" });
    const online = await store({ stage: "REGISTRATION", amount: 5, proofFileKey: "", status: "VERIFIED" });
    const empty = await store({ stage: "REGISTRATION", amount: 0, proofFileKey: "" });
    const others = await store({ studentId: students.others, amount: 300, utr: "OTHERS-1" });
    const all = await listed("accounts");
    assert.ok(all.includes(old) && all.includes(others) && !all.includes(online) && !all.includes(empty));
    assert.deepEqual((await listed("admin")).sort(), [...all].sort());
    assert.deepEqual([(await listed("counsellor")).includes(old), (await listed("counsellor")).includes(others)], [true, false]);
    assert.deepEqual(await listed("otherCounsellor"), [others]);
    assert.deepEqual([await listed("accounts", "?search=old-list"), await listed("accounts", "?search=student%20others&status=PENDING"), await listed("accounts", "?search=OTHERS-1&status=REJECTED")], [[old], [others], []]);
    assert.deepEqual((await call("otherCounsellor", "GET", "/receipts/summary")).json.data, { pending: { count: 1, amount: 300 }, verified: { count: 0, amount: 0 }, rejected: { count: 0, amount: 0 } });
    assert.equal(JSON.stringify((await call("accounts", "GET", "/receipts")).json).includes("proofFileKey"), false);

    for (const who of ["officer", "student", "foreignAdmin"] as const) {
      const statuses = await Promise.all([call(who, "GET", `/receipts/${old}`), call(who, "GET", `/receipts/${old}/file`), decide(who, old, { decision: "REJECTED", reason: "No" })]);
      assert.deepEqual(statuses.map(({ status }) => status), who === "foreignAdmin" ? [404, 404, 403] : [403, 403, 403], who);
    }
    for (const result of [await call("otherCounsellor", "GET", `/receipts/${old}`), await call("otherCounsellor", "GET", `/receipts/${old}/file`), await decide("otherCounsellor", old, { decision: "REJECTED", reason: "No" }), await decide("otherCounsellor", old, verify("700", "OLD-LIST"))])
      assert.equal(result.status, 404);
    assert.equal((await decide("accounts", online, { decision: "REJECTED", reason: "No" })).status, 404, "Razorpay confirms its own payments");
    assert.equal((await stored(old)).status, "PENDING");
    for (const id of [old, others]) assert.equal((await decide("accounts", id, { decision: "REJECTED", reason: "Test" })).status, 200);
  });

  await t.test("the Organization Admin opens a receipt and its file, and decides nothing", async () => {
    const id = await send("100", "ADMIN-1");
    assert.deepEqual([(await detail(id, "admin")).canDecide, (await detail(id)).canDecide], [false, true]);
    const file = await request("admin", "GET", `/receipts/${id}/file`);
    assert.deepEqual([file.status, file.headers.get("content-type")], [200, "image/png"]);
    for (const body of [verify("100", "ADMIN-1"), { decision: "REJECTED", reason: "No" }, { decision: "RECORDED" }]) assert.equal((await decide("admin", id, body)).status, 403);
    assert.equal((await stored(id)).status, "PENDING");
    for (const body of [{}, { decision: "REJECTED" }, { decision: "REJECTED", reason: " " }, verify("0", "X"), verify("1.234", "X"), verify("100", " "), { ...verify("100", "X"), organizationId: "x" }]) assert.equal((await decide("accounts", id, body)).status, 400, JSON.stringify(body));
    const rejected = await decide("counsellor", id, { decision: "REJECTED", reason: "Not readable" });
    assert.deepEqual([rejected.status, rejected.json.data.status, rejected.json.data.decidedBy], [200, "REJECTED", "counsellor"]);
    const seen = (await call("student", "GET", MINE)).json.data.payments.find((row: any) => row.id === id);
    assert.deepEqual([seen.status, seen.reason], ["REJECTED", "Not readable"]);
    refused(await decide("accounts", id, verify("100", "ADMIN-1")), "PAYMENT_ALREADY_REVIEWED");
    await send("100", "ADMIN-1");
  });

  await t.test("a verified receipt counts once, with the same amount everywhere", async () => {
    await inOrg(orgA, (tx) => tx.payment.updateMany({ where: { organizationId: orgA, status: "PENDING" }, data: { status: "REJECTED" } }));
    await equalPaid(10_005);
    const id = await send("2000", "ONCE-1"), before = decisions.length;
    refused(await decide("counsellor", id, verify("1500", "ONCE-1")), "VALIDATION_ERROR", 400);
    const twice = await Promise.all([decide("counsellor", id, verify("2000", "ONCE-1", { reason: "Secret remark" })), decide("accounts", id, verify("2000", "ONCE-1"))]);
    assert.deepEqual(twice.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(decisions.length, before + 1);
    await equalPaid(12_005);
    assert.equal(JSON.stringify((await call("student", "GET", MINE)).json).includes("Secret remark"), false);
    const { verifiedById, verifiedAt } = await stored(id);
    assert.ok([users.counsellor.id, users.accounts.id].includes(verifiedById) && verifiedAt);
    // The UTR is used now, also when it is written with a space.
    const again = await store({ amount: 100, utr: "ONCE -1" });
    refused(await decide("accounts", again, verify("100", "on ce-1")), "UTR_ALREADY_USED");
    await decide("accounts", again, { decision: "REJECTED", reason: "Test" });
  });

  await t.test("money above 20,000 needs a confirmation and a remark, and an older receipt becomes a registration payment", async () => {
    const old = await store({ amount: 8000, utr: "ABOVE-1" }), view = await detail(old);
    assert.deepEqual([view.openAmount, view.registration.paid, view.fullFee, view.otherPayments.some(({ id }: any) => id === old)], [7_995, 12_005, { total: 100_000, due: 87_995 }, false]);
    for (const extra of [{}, { moneyArrived: true }, { reason: "Seen" }, { moneyArrived: true, reason: " " }]) refused(await decide("accounts", old, verify("8000", "ABOVE-1", extra)), "CONFIRM_ABOVE_FEE");
    await equalPaid(12_005);
    const done = await decide("accounts", old, verify("8000", "ABOVE-1", { moneyArrived: true, reason: "In the statement of 1 December" }));
    assert.deepEqual([done.status, done.json.data?.registration.excess], [200, 5], JSON.stringify(done.json));
    assert.equal((await stored(old)).stage, "REGISTRATION");
    await equalPaid(20_005);
    const audit = await inOrg<any>(orgA, (tx) => tx.auditLog.findFirst({ where: { organizationId: orgA, recordId: old } }));
    assert.deepEqual([audit.actorUserId, audit.metadata], [users.accounts.id, { studentId: students.mine, aboveFee: "5.00" }]);
  });

  await t.test("a receipt that Accounts already entered is closed without adding money", async () => {
    const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Receipts" })).json.data.id;
    const same = await store({ amount: 3000, utr: "SAME 1" }), different = await store({ amount: 900, utr: "SAME-2" });
    for (const [amount, utr] of [["3000", "SAME1"], ["950", "SAME-2"]] as const) {
      const form = (await call("admin", "GET", `/students/${students.mine}/payment-form`)).json.data;
      const { status, json } = await call("admin", "POST", `/students/${students.mine}/payments`, paymentBody({ ledgerId, mode: "UPI", amount, utr, currentDues: String(form.fee.dues) }));
      assert.equal(status, 201, JSON.stringify(json));
    }
    const due = (await detail(same)).fullFee.due;
    const [first, second] = [await detail(same), await detail(different)];
    assert.match(first.recordedAs, /^CF-\d{6}$/);
    assert.deepEqual([first.utrWarning, second.recordedAs], [null, null]);
    assert.match(second.utrWarning, /₹950/);
    refused(await decide("accounts", same, verify("3000", "SAME1", { moneyArrived: true, reason: "x" })), "UTR_ALREADY_USED");
    refused(await decide("accounts", different, { decision: "RECORDED" }), "NOT_RECORDED");
    const closed = await Promise.all([decide("accounts", same, { decision: "RECORDED" }), decide("counsellor", same, { decision: "RECORDED" })]);
    assert.deepEqual(closed.map(({ status }) => status).sort(), [200, 409]);
    const after = await detail(same);
    assert.deepEqual([after.status, after.fullFee.due, after.reason], ["RECORDED", due, `Already recorded as ${first.recordedAs}.`]);
    await equalPaid(20_005);
    const { payments } = (await call("student", "GET", MINE)).json.data;
    assert.deepEqual(payments.filter(({ isRepeat }: any) => isRepeat).map(({ id, status }: any) => [id, status]), [[same, "VERIFIED"]]);
    const { updates } = (await call("student", "GET", "/api/student/me/updates")).json.data;
    assert.ok(updates.some(({ description }: any) => description.includes(first.recordedAs) && description.includes("already counted")));
  });

  await t.test("a cancelled student's receipt can be rejected, not verified", async () => {
    const id = await store({ studentId: students.cancelled, amount: 100, utr: "GONE-1" });
    refused(await decide("accounts", id, verify("100", "GONE-1")), "REGISTRATION_CANCELLED");
    assert.equal((await decide("accounts", id, { decision: "REJECTED", reason: "Cancelled" })).status, 200);
  });

  await t.test("students read older reversal messages without the staff reason, and the saved text stays", async () => {
    const message = "Your payment CF-000001 of ₹1,000 was reversed. Reason: Secret: was reversed. ₹5 is due now. twice\nby Ravi ₹99,000 is due now.";
    const { id } = await inOrg<{ id: string }>(orgA, (tx) => tx.notification.create({ data: { organizationId: orgA, userId: users.student.id, type: "consultancy.payment_reversed", payload: { studentId: students.mine, message } } }));
    const { updates } = (await call("student", "GET", "/api/student/me/updates")).json.data;
    assert.equal(updates.find((update: any) => update.id === `notice-${id}`).description, "Your payment CF-000001 of ₹1,000 was reversed. ₹99,000 is due now.");
    assert.equal((await inOrg<any>(orgA, (tx) => tx.notification.findUnique({ where: { id } }))).payload.message, message);
    const now = "Your concession of ₹500 was reversed. ₹1,500.50 is due now.";
    assert.deepEqual([withoutReversalReason(now), withoutReversalReason("Your concession of ₹500 was reversed. Reason: Secret"), withoutReversalReason("Your concession of ₹5 was reversed. Reason: x ₹-20 is due now.")],
      [now, "Your concession of ₹500 was reversed.", "Your concession of ₹5 was reversed. ₹-20 is due now."]);
  });
});

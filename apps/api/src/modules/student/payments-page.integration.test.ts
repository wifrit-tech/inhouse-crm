import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { call, fee, inOrg, orgA, paymentBody, request, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { useFakeCloudinary } from "./cloudinary-test-fake.js";

const PAGE = "/api/student/me/payments";
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("receipt")]);
const receiptForm = (amount: string, utr: string) => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ amount, utr, paidOn: "2026-12-01" })) form.set(key, value);
  form.set("file", new File([new Uint8Array(PNG)], "receipt.png"));
  return form;
};
const send = (amount: string, utr: string = randomUUID(), who: Who = "student") => call(who, "POST", `${PAGE}/proof`, receiptForm(amount, utr));
const page = async () => {
  const { status, json } = await call("student", "GET", PAGE);
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
const registration = async () => {
  const { paid, pending, remaining, excess } = (await page()).registration;
  return [paid, pending, remaining, excess];
};
const refused = ({ status, json }: Awaited<ReturnType<typeof call>>, code: string, expected = 409) =>
  assert.deepEqual([status, json?.error], [expected, code], JSON.stringify(json));
const change = (where: object, data: object) => inOrg(orgA, (tx) => tx.payment.updateMany({ where: { organizationId: orgA, ...where }, data }));
const student = (name: keyof typeof students, rest: string) => `/students/${students[name]}/${rest}`;

test("student Payments page", async (t) => {
  const storage = useFakeCloudinary(t);
  await inOrg(orgA, (tx) => tx.student.update({ where: { id: students.mine }, data: { userId: users.student.id } }));

  await t.test("only a student opens it, and it starts with what was verified", async () => {
    for (const who of ["admin", "accounts", "counsellor", "foreignAdmin"] as const) assert.equal((await call(who, "GET", PAGE)).status, 403, who);
    const data = await page();
    // Accounts verified 10,000 for a receipt of 9,000. A rejected receipt does not count.
    assert.deepEqual([data.registration, data.fullFee, data.receipt], [{ limit: 20_000, paid: 10_000, pending: 0, remaining: 10_000, excess: 0, refunded: 0 }, null, { isShown: true, blocked: null }]);
    assert.deepEqual(data.payments.map(({ status, amount, submittedAmount }: any) => [status, amount, submittedAmount]).sort(), [["REJECTED", 500, null], ["VERIFIED", 10_000, 9_000]]);
  });

  await t.test("receipts can never add up to more than the unpaid amount", async () => {
    refused(await send("10000.01"), "ABOVE_REGISTRATION_FEE");
    for (const amount of ["0", "-1", "1.234", "1e3", ""]) assert.equal((await send(amount)).status, 400, amount);
    assert.equal(storage.files.size, 0);
    // Two different receipts at the same moment: only one fits.
    const both = await Promise.all([send("6000", "UTR-A"), send("6000", "UTR-B")]);
    assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409]);
    assert.deepEqual([await registration(), storage.files.size], [[10_000, 6_000, 4_000, 0], 1]);
    // A receipt that was sent before this rule also uses the limit.
    await inOrg(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: students.mine, stage: "REMAINING", amount: 4000, proofFileKey: "old", attemptNo: 1, status: "PENDING" } }));
    const data = await page();
    assert.deepEqual([data.registration.remaining, data.receipt.isShown, /still being checked/.test(data.receipt.blocked)], [0, true, true]);
    refused(await send("1"), "ABOVE_REGISTRATION_FEE");
    await change({ stage: "REMAINING" }, { status: "REJECTED", rejectionReason: "Not received" });
  });

  await t.test("a double click saves one receipt, and a used UTR is refused", async () => {
    const files = storage.files.size;
    const twice = await Promise.all([send("1000", "UTR-TWICE"), send("1000", "UTR-TWICE")]);
    assert.deepEqual(twice.map(({ status }) => status), [201, 201]);
    assert.equal(twice[0]!.json.data.id, twice[1]!.json.data.id);
    assert.deepEqual([await registration(), storage.files.size], [[10_000, 7_000, 3_000, 0], files + 1]);
    refused(await send("500", " utr-twice "), "UTR_ALREADY_USED");
    assert.equal(storage.files.size, files + 1);
  });

  await t.test("a rejected receipt stays in the list with its reason, and its amount can be sent again", async () => {
    await change({ utr: "UTR-TWICE" }, { status: "REJECTED", rejectionReason: "Not readable" });
    const again = await send("1000", "UTR-TWICE");
    assert.equal(again.status, 201, JSON.stringify(again.json));
    const same = (await page()).payments.filter(({ reference }: any) => reference === "UTR-TWICE");
    assert.deepEqual(same.map(({ status, reason, files }: any) => [status, reason, files.length]).sort(), [["PENDING", null, 1], ["REJECTED", "Not readable", 1]]);
    const { updates } = (await call("student", "GET", "/api/student/me/updates")).json.data;
    assert.deepEqual(updates.filter(({ id }: any) => id.startsWith("proof-")).map(({ status, link }: any) => [status, link]).sort(),
      [["PENDING", "/student-portal/payments"], ["PENDING", "/student-portal/payments"], ["REJECTED", "/student-portal/payments"]]);
  });

  await t.test("payments that Accounts recorded show the same totals as Accounts sees, without staff notes", async () => {
    await change({ status: "PENDING" }, { status: "REJECTED", rejectionReason: "Test" });
    const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Secret Ledger" })).json.data.id;
    assert.equal((await call("admin", "PUT", student("mine", "fee"), fee("100000", null))).status, 200);
    const pay = async (name: "mine" | "others", fields: Record<string, string>) => {
      const form = (await call("admin", "GET", student(name, "payment-form"))).json.data;
      const { status, json } = await call("admin", "POST", student(name, "payments"), paymentBody({ ledgerId, currentDues: String(form.fee.dues), ...fields }));
      assert.equal(status, 201, JSON.stringify(json));
      return json.data as { entryId: string; receiptNo: string };
    };
    const upi = await pay("mine", { mode: "UPI", amount: "5000", utr: "UPI-1", narration: "Secret Narration", receivedBy: "Secret Cashier" });
    await pay("mine", { mode: "CHEQUE", amount: "2000" });
    refused(await send("100", "UPI-1"), "UTR_ALREADY_USED");

    const { json } = await call("student", "GET", PAGE), staff = (await call("admin", "GET", student("mine", "payment-form"))).json.data.fee;
    const { fullFee, payments } = json.data;
    assert.deepEqual(fullFee, { total: 100_000, registration: 10_000, paid: 5_000, concession: 0, chequesPending: 2_000, remaining: 85_000, excess: 0 });
    assert.deepEqual([fullFee.registration, fullFee.paid, fullFee.remaining, fullFee.chequesPending], [staff.registration, staff.paid, staff.dues, staff.chequesPending].map(Number));
    assert.equal(/Secret|Test Cashier|fileKey|cloudinary/i.test(JSON.stringify(json)), false);
    const row = payments.find(({ id }: any) => id === upi.entryId);
    assert.deepEqual([row.status, row.amount, row.reference, row.receiptNo, row.mode, row.files.length], ["VERIFIED", 5_000, "UPI-1", upi.receiptNo, "UPI", 1]);
    assert.equal(payments.find(({ mode }: any) => mode === "Cheque").status, "CHEQUE_PENDING");

    // Their own file opens and downloads. Nobody else's does.
    const opened = await request("student", "GET", row.files[0]);
    assert.deepEqual([opened.status, opened.headers.get("content-type"), opened.headers.get("cache-control")], [200, "image/png", "private, no-store"]);
    assert.match((await request("student", "GET", `${row.files[0]}?download=1`)).headers.get("content-disposition")!, /^attachment/);
    await inOrg(orgA, (tx) => tx.consultancyAccount.create({ data: { studentId: students.others, organizationId: orgA, totalFee: 40000 } }));
    const theirs = await pay("others", { mode: "UPI", amount: "1000" });
    for (const path of [`${PAGE}/consultancy/${theirs.entryId}/files/0`, `${PAGE}/consultancy/${upi.entryId}/files/1`, `${PAGE}/consultancy/${upi.entryId}/files/x`])
      assert.equal((await call("student", "GET", path)).status, 404, path);
    for (const who of ["admin", "accounts", "foreignAdmin"] as const) assert.equal((await call(who, "GET", row.files[0])).status, 403, who);
    const theirReceipt = await inOrg<{ id: string }>(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: students.others, stage: "REGISTRATION", amount: 10, proofFileKey: "x", attemptNo: 1, status: "PENDING" } }));
    assert.equal((await call("student", "GET", `${PAGE}/${theirReceipt.id}/proof`)).status, 404);
    assert.equal((await page()).payments.some(({ id }: any) => [theirs.entryId, theirReceipt.id].includes(id)), false);

    // A reversal is shown, without its reason, reference or file. Staff still see the reason.
    assert.equal((await call("admin", "POST", student("mine", `entries/${upi.entryId}/reversal`), { reason: "Secret reason", requestId: randomUUID() })).status, 201);
    const reversed = (await page()).payments.find(({ id }: any) => id === upi.entryId);
    assert.deepEqual([reversed.status, reversed.reference, reversed.files], ["REVERSED", null, []]);
    assert.equal((await call("student", "GET", row.files[0])).status, 404);
    const notices = await inOrg<any[]>(orgA, (tx) => tx.notification.findMany({ where: { organizationId: orgA, type: "consultancy.payment_reversed" } }));
    assert.deepEqual(notices.map(({ userId, payload }) => [userId === users.student.id, payload.message.includes("Secret reason")]).filter(([isStudent]) => isStudent), [[true, false]]);
    assert.ok(notices.some(({ userId, payload }) => userId !== users.student.id && payload.message.includes("Secret reason")));
  });

  await t.test("once 20,000 is verified the button is gone and the API takes no receipt", async () => {
    await inOrg(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: students.mine, stage: "REGISTRATION", amount: 16254, amountPaid: 16254, proofFileKey: "", attemptNo: 90, status: "VERIFIED" } }));
    const files = storage.files.size, data = await page();
    assert.deepEqual([await registration(), data.receipt.isShown], [[26_254, 0, 0, 6_254], false]);
    refused(await send("1"), "REGISTRATION_ALREADY_PAID");
    assert.equal(storage.files.size, files);
  });

  await t.test("a cancelled student sends no receipt", async () => {
    await change({ attemptNo: 90 }, { status: "REJECTED" });
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: students.mine }, data: { cancelledAt: new Date(), cancelledById: users.admin.id, cancelReason: "Test" } }));
    refused(await send("1"), "REGISTRATION_CANCELLED");
  });
});

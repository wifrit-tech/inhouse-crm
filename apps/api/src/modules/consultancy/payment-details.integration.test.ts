import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { allow, call, fee, ids, inOrg, listed, orgA, paymentBody, request, students, users, type Who } from "./consultancy-test-setup.js";

type Name = keyof typeof students;
type Fields = Record<string, string | undefined>;
const path = (name: Name, rest: string) => `/students/${students[name]}/${rest}`;
const data = async (route: string, who: Who = "admin") => {
  const { status, json } = await call(who, "GET", route);
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
const totals = async (name: Name = "mine") => {
  const { paid, dues, chequesPending } = (await data(path(name, "payment-form"))).fee;
  return [paid, dues, chequesPending].map(Number);
};
const refused = ({ status, json }: Awaited<ReturnType<typeof call>>, expected: number, code: string) => {
  assert.deepEqual([status, json?.error], [expected, code], JSON.stringify(json));
  return json.message as string;
};
const line = async (id: string, name: Name = "mine") => (await data(path(name, "statement"))).lines.find((item: any) => item.id === id);
const notices = (type: string) => inOrg<any[]>(orgA, (tx) => tx.notification.findMany({ where: { organizationId: orgA, type }, orderBy: { createdAt: "asc" } }));

test("Consultancy payment details", async (t) => {
  const storage = useFakeCloudinary(t);
  const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Main" })).json.data.id;
  const pay = async (name: Name, fields: Fields = {}, files?: File[], who: Who = "admin") =>
    call(who, "POST", path(name, "payments"), paymentBody({ ledgerId, currentDues: String((await data(path(name, "payment-form"))).fee.dues), ...fields }, files));
  const paid = async (...args: Parameters<typeof pay>) => {
    const { status, json } = await pay(...args);
    assert.equal(status, 201, JSON.stringify(json));
    return json.data.entryId as string;
  };
  const cheque = (name: Name, id: string, status: string, who: Who = "admin") => call(who, "PATCH", path(name, `payments/${id}/cheque`), { status });
  const reverse = (id: string) => call("admin", "POST", path("mine", `entries/${id}/reversal`), { reason: "Wrong entry.", requestId: randomUUID() });
  await inOrg(orgA, (tx) => tx.student.update({ where: { id: students.mine }, data: { userId: users.student.id } }));

  await t.test("a student is listed, and gets a fee, only after the registration fee is complete", async () => {
    const complete = (date: Date | null) => inOrg(orgA, (tx) => tx.student.updateMany({ where: { id: { in: [students.direct, students.others] } }, data: { registrationCompletedAt: date } }));
    await complete(null);
    assert.deepEqual(await listed("admin", "/students"), ids("mine", "cancelled"));
    assert.equal((await data("/students/summary")).total, 2);
    assert.equal((await (await request("admin", "GET", "/export/students?format=csv&columns=fullName")).text()).includes("direct"), false);
    refused(await call("admin", "PUT", path("direct", "fee"), fee("5000", null)), 409, "REGISTRATION_NOT_COMPLETE");
    // A fee that was added before this rule stays visible and can still be changed and paid.
    await inOrg(orgA, (tx) => tx.consultancyAccount.create({ data: { studentId: students.others, organizationId: orgA, totalFee: 40000 } }));
    assert.deepEqual(await listed("admin", "/students"), ids("mine", "cancelled", "others"));
    assert.equal((await call("admin", "PUT", path("others", "fee"), fee("50000", "40000"))).status, 200);
    await complete(new Date());
    assert.deepEqual(await listed("admin", "/students"), ids("mine", "cancelled", "others", "direct"));
    assert.equal((await call("admin", "PUT", path("mine", "fee"), fee("90000", null))).status, 200);
  });

  await t.test("each mode needs its own details and takes no others", async () => {
    const cases: Array<[Fields, RegExp]> = [
      [{ mode: "BANK_TRANSFER", senderName: " " }, /sender/], [{ mode: "CARD", cardType: "VISA" }, /card type/], [{ mode: "CARD", approvalNumber: "" }, /approval/],
      [{ mode: "CARD", cardLast4: "123" }, /last 4/], [{ mode: "CARD", cardLast4: "4242424242424242" }, /last 4/], [{ mode: "CARD", approvalNumber: "4242424242424242" }, /approval/],
      [{ mode: "CARD", narration: "Card 4242 4242 4242 4242" }, /full card number/], [{ mode: "CARD", receivedBy: "4242-4242-4242-4242" }, /full card number/],
      [{ mode: "CARD", cvv: "123" }, /Check the form/], [{ mode: "CARD", utr: "X1" }, /Check the form/], [{ mode: "CASH", utr: "X1" }, /Check the form/],
      [{ mode: "CHEQUE", chequeNumber: "12" }, /cheque number/], [{ mode: "CHEQUE", chequeDate: "2026-02-30" }, /date on the cheque/], [{ mode: "CHEQUE", chequeBank: "-" }, /bank/],
      [{ mode: "CHEQUE", chequeStatus: "CLEARED" }, /Check the form/], [{ mode: "CHEQUE", restAsConcession: "true" }, /after it is cleared/],
    ];
    for (const [fields, message] of cases) assert.match(refused(await pay("mine", fields), 400, "VALIDATION_ERROR"), message, JSON.stringify(fields));
    for (const [mode, message] of [["UPI", /screenshot/], ["BANK_TRANSFER", /receipt/], ["CARD", /slip/], ["CHEQUE", /photo/]] as const)
      assert.match(refused(await pay("mine", { mode }, []), 400, "FILE_REQUIRED"), message);
    assert.deepEqual([storage.files.size, await totals()], [0, [0, 80000, 0]]);
  });

  await t.test("the statement shows what was entered", async () => {
    const card = await line(await paid("mine", { mode: "CARD", cardType: "CREDIT", cardLast4: "1111", approvalNumber: "A1B2C3", receivedBy: "Front Desk" }));
    assert.deepEqual([card.card, card.receivedBy, card.createdBy, card.utr, card.debit], [{ type: "CREDIT", last4: "1111", approvalNumber: "A1B2C3" }, "Front Desk", "admin", null, "1000"]);
    const transfer = await line(await paid("mine", { mode: "BANK_TRANSFER", utr: "NEFT 1", senderName: "Parent Name" }));
    assert.deepEqual([transfer.senderName, transfer.utr, transfer.ledger.name, transfer.card, transfer.cheque], ["Parent Name", "NEFT1", "Main", null, null]);
    assert.deepEqual(await totals(), [2000, 78000, 0]);
    refused(await pay("others", { mode: "CARD", cardLast4: "1111", approvalNumber: "a1b2c3" }), 409, "APPROVAL_ALREADY_USED");
    // Approval numbers are short, so another card may really have the same one.
    await paid("others", { mode: "CARD", cardLast4: "2222", approvalNumber: "A1B2C3" });
  });

  await t.test("student, counsellor and Accounts are told at once", async () => {
    const sent = await notices("consultancy.payment_added");
    const mine = sent.filter(({ payload }) => payload.studentId === students.mine);
    assert.deepEqual(mine.slice(0, 3).map(({ userId }) => userId).sort(), [users.student.id, users.counsellor.id, users.accounts.id].sort());
    const message = (id: string) => mine.find(({ userId }) => userId === id)!.payload.message;
    assert.match(message(users.student.id), /^Your consultancy payment of ₹1,000 received \(CF-000001\)\. ₹79,000 is due now\.$/);
    assert.match(message(users.accounts.id), /^Student mine: consultancy payment/);
  });

  let first = "";
  await t.test("a cheque lowers the dues only when it is cleared, and its money is not collected twice", async () => {
    first = await paid("mine", { mode: "CHEQUE", amount: "70000", chequeNumber: "000123", chequeBank: "HDFC Bank" });
    assert.deepEqual(await totals(), [2000, 78000, 70000]);
    const waiting = await line(first);
    assert.deepEqual([waiting.debit, waiting.amount, waiting.cheque], [null, "70000", { number: "000123", date: "2026-12-01", bank: "HDFC Bank", status: "PENDING", statusOn: null }]);
    assert.match(refused(await pay("mine", { amount: "8000.01" }), 409, "AMOUNT_ABOVE_DUES"), /₹8,000, because cheques of ₹70,000/);
    refused(await call("admin", "PUT", path("mine", "fee"), fee("81999", "90000")), 409, "FEE_BELOW_RECEIVED");
    refused(await call("admin", "POST", `/api/organization/students/${students.mine}/cancel-registration`, { reason: "x", confirmPaid: true }), 409, "CHEQUE_PENDING");
    const row = (await data("/receivables")).find(({ studentId }: any) => studentId === students.mine);
    assert.deepEqual([row.paid, row.dues], ["12000", "78000"]);
    const cover = await paid("mine", { mode: "CHEQUE", amount: "8000", chequeNumber: "000124" });
    assert.equal((await data(path("mine", "payment-form"))).blocked.code, "CHEQUES_PENDING");
    assert.equal((await reverse(cover)).status, 201);
    assert.deepEqual(await totals(), [2000, 78000, 70000], "reversing a pending cheque takes no money back");
    const { lines, fee: sums } = await data(path("mine", "statement"));
    assert.equal(lines.find(({ type }: any) => type === "REVERSAL").credit, null);
    assert.equal(Number(lines.at(-1).balance), Number(sums.registration) + Number(sums.paid));
    refused(await cheque("mine", cover, "CLEARED"), 409, "ALREADY_REVERSED");
  });

  await t.test("the same cheque cannot be saved twice, also at the same moment", async () => {
    refused(await pay("others", { mode: "CHEQUE", chequeNumber: "000123", chequeBank: "hdfc-bank" }), 409, "CHEQUE_ALREADY_USED");
    refused(await pay("mine", { mode: "CHEQUE", chequeNumber: "000123", chequeBank: "HDFC" }), 409, "CHEQUE_ALREADY_USED");
    const files = storage.files.size;
    const race = await Promise.all((["others", "direct"] as const).map(async (name) => {
      if (name === "direct") await call("admin", "PUT", path(name, "fee"), fee("50000", null));
      return pay(name, { mode: "CHEQUE", chequeNumber: "777777", chequeBank: "SBI" });
    }));
    assert.deepEqual(race.map(({ status }) => status).sort(), [201, 409], JSON.stringify(race));
    assert.equal(storage.files.size, files + 1);
    await paid("others", { mode: "CHEQUE", chequeNumber: "000123", chequeBank: "Axis" });
  });

  await t.test("only people who may collect the fee of this student can change a cheque", async () => {
    await allow("accounts", ["consultancy:receivables", "consultancy:statement"]);
    await allow("counsellor", ["consultancy:receivables", "consultancy:collect"]);
    await allow("otherCounsellor", ["consultancy:receivables", "consultancy:collect"]);
    refused(await cheque("mine", first, "CLEARED", "accounts"), 403, "FORBIDDEN");
    refused(await cheque("mine", first, "CLEARED", "otherCounsellor"), 404, "NOT_FOUND");
    refused(await cheque("mine", first, "CLEARED", "foreignAdmin"), 404, "NOT_FOUND");
    refused(await cheque("others", first, "CLEARED"), 404, "NOT_FOUND");
    assert.equal((await call("student", "PATCH", path("mine", `payments/${first}/cheque`), { status: "CLEARED" })).status, 403);
    assert.equal((await call("admin", "PATCH", path("mine", `payments/${first}/cheque`), { status: "CLEARED" }, { "x-test-workspace": "SAAS" })).status, 403);
    refused(await cheque("mine", first, "PENDING"), 400, "VALIDATION_ERROR");
    assert.deepEqual(await totals(), [2000, 78000, 70000]);
  });

  await t.test("clearing counts the money once, and a decided cheque stays decided", async () => {
    const clicks = await Promise.all([1, 2, 3].map(() => cheque("mine", first, "CLEARED", "counsellor")));
    assert.deepEqual(clicks.map(({ status, json }) => [status, json.data?.dues]), [[200, "8000"], [200, "8000"], [200, "8000"]], JSON.stringify(clicks));
    assert.deepEqual(await totals(), [72000, 8000, 0]);
    refused(await cheque("mine", first, "BOUNCED"), 409, "CHEQUE_ALREADY_DECIDED");
    const cleared = await line(first);
    assert.deepEqual([cleared.debit, cleared.cheque.status, cleared.canBeReversed], ["70000", "CLEARED", true]);
    const audits = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, action: "consultancy.cheque_cleared" } }));
    assert.deepEqual(audits.map(({ actorUserId, metadata }) => [actorUserId, metadata.entryId]), [[users.counsellor.id, first]]);
    assert.deepEqual((await notices("consultancy.cheque_cleared")).map(({ userId }) => userId).sort(), [users.student.id, users.counsellor.id, users.accounts.id].sort());
    assert.equal((await reverse(first)).json.data.dues, "78000", "a cleared cheque is reversed like any payment");
  });

  await t.test("a bounced cheque never counted, and may be brought again", async () => {
    const id = await paid("mine", { mode: "CHEQUE", amount: "5000", chequeNumber: "555555" });
    assert.deepEqual((await cheque("mine", id, "BOUNCED")).json.data.dues, "78000");
    assert.deepEqual(await totals(), [2000, 78000, 0]);
    const bounced = await line(id);
    assert.deepEqual([bounced.debit, bounced.cheque.status, bounced.canBeReversed], [null, "BOUNCED", false]);
    refused(await reverse(id), 409, "CHEQUE_BOUNCED");
    refused(await cheque("mine", id, "CLEARED"), 409, "CHEQUE_ALREADY_DECIDED");
    await paid("mine", { mode: "CHEQUE", amount: "5000", chequeNumber: "555555" });
    assert.match((await notices("consultancy.cheque_bounced"))[0].payload.message, /bounced/);
  });

  await t.test("the rest as a concession leaves out pending cheques", async () => {
    const { status, json } = await pay("mine", { amount: "3000", restAsConcession: "true" });
    assert.deepEqual([status, json.data?.concession, json.data?.dues], [201, "70000", "5000"], JSON.stringify(json));
  });

  await t.test("nothing is collected while the student pays the registration fee online", async () => {
    await inOrg(orgA, async (tx) => {
      const account = await tx.paymentReceivingAccount.create({ data: { organizationId: orgA, kind: "RAZORPAY", name: "Razorpay" } });
      await tx.paymentAttempt.create({ data: { organizationId: orgA, studentId: students.others, groupId: randomUUID(), accountId: account.id, amount: 100, status: "STARTED", countedOn: new Date("2026-12-01") } });
    });
    refused(await pay("others"), 409, "PAYMENT_IN_PROGRESS");
  });

  await t.test("the database itself refuses incomplete details and full card numbers", async () => {
    const insert = (extra: Record<string, unknown>) => inOrg(orgA, (tx) => tx.consultancyEntry.create({ data: {
      organizationId: orgA, studentId: students.others, type: "PAYMENT", entryDate: new Date("2026-12-01"), particulars: "Consultancy Fee", amount: 1, ledgerId, receiptNumber: 5000 + Math.floor(Math.random() * 1e6),
      requestId: randomUUID(), createdById: users.admin.id, paidAt: new Date(), receivedBy: "Desk", narration: "x", fileKeys: ["test"], ...extra } }));
    const card = { mode: "CARD", cardType: "DEBIT", cardLast4: "9999", approvalNumber: "OK1" }, chequeRow = { mode: "CHEQUE", chequeNumber: "999999", chequeDate: new Date("2026-12-01"), chequeBank: "SBI" };
    for (const extra of [{ ...card, cardLast4: "42424242" }, { ...card, approvalNumber: null }, { ...card, utr: "X" }, { ...card, fileKeys: [] }, chequeRow, { ...chequeRow, chequeStatus: "CLEARED" }, { mode: "UPI" }, { mode: "CASH", narration: null }])
      await assert.rejects(insert(extra), JSON.stringify(extra));
    await insert(card);
  });
});

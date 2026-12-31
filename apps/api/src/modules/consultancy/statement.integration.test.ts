import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { allow, call, fee, inOrg, orgA, paymentBody, request, students, users, type Who } from "./consultancy-test-setup.js";
import { indiaToday } from "./fees.js";

type Name = keyof typeof students;
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("test image")]);
const path = (name: Name, rest: string) => `/students/${students[name]}/${rest}`;
const statement = async (name: Name, who: Who = "admin") => {
  const { status, json } = await call(who, "GET", path(name, "statement"));
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
const reversal = (reason = "Entered by mistake", requestId: string = randomUUID()) => ({ reason, requestId });
const reverse = (who: Who, name: Name, entryId: string, body: unknown = reversal()) => call(who, "POST", path(name, `entries/${entryId}/reversal`), body);
const refused = ({ status, json }: Awaited<ReturnType<typeof call>>, expected: number, code: string) =>
  assert.deepEqual([status, json?.error], [expected, code], JSON.stringify(json));
/** What the user reads in each line. */
const shown = (lines: any[]) => lines.map(({ particulars, amount, debit, credit, balance }) => [particulars, amount, debit, credit, balance]);
const accountOf = (name: Name) => inOrg<any>(orgA, (tx) => tx.consultancyAccount.findFirst({ where: { organizationId: orgA, studentId: students[name] } }));
const today = indiaToday();

test("Statement and reversal", async (t) => {
  const storage = useFakeCloudinary(t);
  const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Main", bankAccount: "Test Bank 0001", company: "Test Company" })).json.data.id;
  const pay = async (name: Name, fields: Record<string, string> = {}, files = 0, who: Who = "admin") => {
    const { dues } = (await call("admin", "GET", path(name, "payment-form"))).json.data.fee;
    const slips = Array.from({ length: files }, () => new File([new Uint8Array(PNG)], "slip.png"));
    return call(who, "POST", path(name, "payments"), paymentBody({ ledgerId, currentDues: dues, ...fields }, files ? slips : undefined));
  };
  const paid = async (...args: Parameters<typeof pay>) => {
    const { status, json } = await pay(...args);
    assert.equal(status, 201, JSON.stringify(json));
    return json.data.entryId as string;
  };
  for (const [name, total] of [["mine", "90000"], ["others", "50000"]] as const)
    assert.equal((await call("admin", "PUT", path(name, "fee"), fee(total, null))).status, 200);
  const first = await paid("mine", { amount: "5000.50", mode: "UPI", utr: "UTR 1", narration: "First part", paidAt: "2026-08-05T11:30" }, 2);

  await t.test("needs the page and View Statement, and reversing needs Reverse Entry too", async () => {
    const denied = async (who: Who, headers = {}) => {
      assert.equal((await call(who, "GET", path("mine", "statement"), undefined, headers)).status, 403, who);
      assert.equal((await call(who, "POST", path("mine", `entries/${first}/reversal`), reversal(), headers)).status, 403, who);
    };
    for (const who of ["accounts", "counsellor", "student"] as const) await denied(who);
    await allow("accounts", ["consultancy:receivables", "consultancy:reverse", "consultancy:collect"]);
    await denied("accounts");
    await allow("counsellor", ["consultancy:statement", "consultancy:reverse"]);
    await denied("counsellor");
    await allow("officer", CONSULTANCY_PERMISSIONS);
    await denied("officer");
    await denied("admin", { "x-test-workspace": "SAAS" });

    await allow("counsellor", ["consultancy:receivables"]);
    await allow("otherCounsellor", ["consultancy:receivables", "consultancy:statement"]);
    assert.equal((await call("counsellor", "GET", path("mine", "statement"))).status, 200);
    assert.equal((await call("otherCounsellor", "GET", path("others", "statement"))).status, 200);
    assert.equal((await reverse("otherCounsellor", "others", first)).status, 403, "View Statement alone does not reverse");
    assert.equal((await accountOf("mine")).paidTotal.toString(), "5000.5");
  });

  await t.test("another counsellor's student and another organization's student are not found", async () => {
    for (const [who, name] of [["counsellor", "others"], ["counsellor", "direct"], ["foreignAdmin", "mine"]] as const) {
      assert.equal((await call(who, "GET", path(name, "statement"))).status, 404, `${who} ${name}`);
      assert.equal((await reverse(who, name, first)).status, 404, `${who} ${name}`);
    }
    assert.equal((await reverse("counsellor", "mine", randomUUID())).status, 404);
    refused(await reverse("admin", "others", first), 404, "NOT_FOUND");
    assert.equal((await accountOf("mine")).paidTotal.toString(), "5000.5");
  });

  await t.test("shows the student, every line with its balance, and the totals", async () => {
    await inOrg(orgA, async (tx) => {
      await tx.student.update({ where: { id: students.mine }, data: { dob: new Date("2007-05-14") } });
      await tx.payment.updateMany({ where: { organizationId: orgA, studentId: students.mine, status: "VERIFIED" }, data: { utr: "REG-UTR", paidOn: new Date("2026-07-20"), verifiedById: users.accounts.id } });
    });
    const { student, fee: totals, lines } = await statement("mine", "counsellor");
    assert.deepEqual(student, {
      studentId: students.mine, registrationId: `REG-${students.mine.slice(0, 8)}`, fullName: "Student mine", fatherName: "Father mine",
      country: "Kazakhstan, Russia", college: "Samara University, Kazan University", dateOfBirth: "2007-05-14T00:00:00.000Z", hasPhoto: false, isCancelled: false,
    });
    assert.deepEqual(totals, { totalFee: "90000", registration: "10000", paid: "5000.5", concession: "0", dues: "74999.5", chequesPending: "0" });
    // By date: the registration payment, the payment of 5 August, and the fee that was added today.
    assert.deepEqual(shown(lines), [
      ["Registration Fee", "10000", "10000", null, "10000"],
      ["Consultancy Fee", "5000.5", "5000.5", null, "15000.5"],
      ["Total fee added", "90000", null, null, "15000.5"],
    ]);
    const [registration, payment, added] = lines;
    assert.deepEqual([registration.date, registration.transNo, registration.ledger, registration.createdBy, registration.fileCount, registration.paidOnline, registration.canBeReversed], ["2026-07-20", "REG-UTR", null, "accounts", 1, false, false]);
    assert.deepEqual({ ...payment, id: "" }, {
      id: "", type: "PAYMENT", date: "2026-08-05", particulars: "Consultancy Fee", amount: "5000.5", debit: "5000.5", credit: null, balance: "15000.5",
      narration: "First part", mode: "UPI", paidOnline: false, ledger: { name: "Main", bankAccount: "Test Bank 0001", company: "Test Company" }, utr: "UTR1",
      transNo: "CF-000001", fileCount: 2, createdBy: "admin", reversedOn: null, canBeReversed: true, concession: null,
      paidAt: "2026-08-05T06:00:00.000Z", receivedBy: "Test Cashier", senderName: null, card: null, cheque: null,
    });
    assert.deepEqual([added.date, added.canBeReversed], [today, false]);
    const reply = await (await request("admin", "GET", path("mine", "statement"))).text();
    assert.ok(!/cloudinary|fileKey|requestId/.test(reply), "stored locations and form IDs are never sent");
  });

  await t.test("an online registration payment shows Razorpay's payment ID", async () => {
    const paymentId = randomUUID();
    await inOrg(orgA, async (tx) => {
      // 19:00 in UTC is already the next day in India.
      await tx.payment.create({ data: { id: paymentId, organizationId: orgA, studentId: students.others, stage: "REGISTRATION", amount: 700, amountPaid: 700, paidOn: new Date("2026-08-01T19:00:00Z"), utr: "pay_Test1", proofFileKey: "", attemptNo: 1, status: "VERIFIED" } });
      await tx.paymentLink.create({ data: { id: randomUUID(), organizationId: orgA, studentId: students.others, stage: "REGISTRATION", amount: 700, status: "PAID", expiresAt: new Date(), createdById: users.admin.id, paymentId, razorpayPaymentId: "pay_Test1" } });
    });
    const [line] = (await statement("others")).lines;
    assert.deepEqual([line.id, line.date, line.paidOnline, line.utr, line.transNo, line.createdBy, line.fileCount, line.debit], [paymentId, "2026-08-02", true, "pay_Test1", "pay_Test1", "Online payment", 0, "700"]);
  });

  await t.test("View Statement alone also shows the photo", async () => {
    storage.files.set("crm/test/photo", PNG);
    await inOrg(orgA, async (tx) => {
      const docTypeId = randomUUID();
      await tx.lookupValue.create({ data: { id: docTypeId, organizationId: orgA, category: "DOCUMENT_TYPE", code: "PASSPORT_SIZE_PHOTO", label: "Photo" } });
      await tx.studentDocument.create({ data: { id: randomUUID(), organizationId: orgA, studentId: students.mine, docTypeId, kind: "UPLOAD", version: 1, storageProvider: "CLOUDINARY", cloudinaryPublicId: "crm/test/photo", cloudinaryResourceType: "image", cloudinaryFormat: "png", fileName: "photo.png", mimeType: "image/png" } });
    });
    assert.equal((await statement("mine", "counsellor")).student.hasPhoto, true);
    assert.equal((await request("counsellor", "GET", path("mine", "photo"))).status, 200);
    assert.equal((await request("otherCounsellor", "GET", path("mine", "photo"))).status, 404);
  });

  await t.test("a reversal needs a reason", async () => {
    for (const body of [{ requestId: randomUUID() }, reversal("   "), reversal("x".repeat(501)), reversal("Wrong", "1"), { ...reversal(), organizationId: orgA }])
      refused(await reverse("admin", "mine", first, body), 400, "VALIDATION_ERROR");
    assert.equal((await statement("mine")).lines.length, 3);
  });

  await t.test("reversing keeps the payment, adds a Cr line and restores the dues", async () => {
    const { status, json } = await reverse("counsellor", "mine", first, reversal("Wrong amount"));
    assert.equal(status, 201, JSON.stringify(json));
    assert.deepEqual(json.data, { totalFee: "90000", registration: "10000", paid: "0", concession: "0", dues: "80000", chequesPending: "0" });
    const { lines } = await statement("mine");
    assert.deepEqual(shown(lines).slice(1), [
      ["Consultancy Fee", "5000.5", "5000.5", null, "15000.5"],
      ["Total fee added", "90000", null, null, "15000.5"],
      ["Reversal of CF-000001", "5000.5", null, "5000.5", "10000"],
    ]);
    assert.deepEqual([lines[1].reversedOn, lines[1].canBeReversed, lines[1].transNo, lines[1].fileCount], [today, false, "CF-000001", 2]);
    assert.deepEqual([lines[3].type, lines[3].date, lines[3].narration, lines[3].createdBy, lines[3].canBeReversed], ["REVERSAL", today, "Wrong amount", "counsellor", false]);
    assert.equal((await request("admin", "GET", path("mine", `payments/${first}/files/1`))).status, 200, "its files still open");
    const row = (await call("admin", "GET", "/receivables")).json.data.find(({ studentId }: any) => studentId === students.mine);
    assert.deepEqual([row.paid, row.dues, row.firstPaymentOn.slice(0, 10)], ["10000", "80000", "2026-07-20"]);
    const log = await inOrg<any>(orgA, (tx) => tx.auditLog.findFirst({ where: { organizationId: orgA, action: "consultancy.payment_reversed" } }));
    assert.deepEqual([log.actorUserId, log.recordId, log.metadata.entryId, log.metadata.receiptNo, log.metadata.amount], [users.counsellor.id, students.mine, first, "CF-000001", "5000.50"]);
    assert.ok(!JSON.stringify(log.metadata).includes("Wrong amount"));
  });

  await t.test("the UTR of a reversed payment can be used again, once, and gets a new receipt number", async () => {
    await paid("others", { mode: "UPI", utr: "utr1", amount: "300" });
    refused(await pay("mine", { mode: "UPI", utr: "UTR1" }), 409, "UTR_ALREADY_USED");
    const receipts = (await statement("others")).lines.flatMap(({ type, transNo }: any) => (type === "PAYMENT" ? [transNo] : []));
    assert.deepEqual(receipts, ["CF-000002"]);
  });

  await t.test("an entry is reversed once, also after a double click or when two people do it together", async () => {
    refused(await reverse("admin", "mine", first), 409, "ALREADY_REVERSED");
    const twice = await paid("mine", { amount: "2000" }), body = reversal();
    const clicks = await Promise.all([1, 2, 3].map(() => reverse("admin", "mine", twice, body)));
    assert.deepEqual(clicks.map(({ status, json }) => [status, json.data?.dues]), [[201, "80000"], [201, "80000"], [201, "80000"]], JSON.stringify(clicks));
    const together = await paid("mine", { amount: "3000" });
    const results = await Promise.all([1, 2].map(() => reverse("admin", "mine", together)));
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409], JSON.stringify(results));
    refused(await reverse("admin", "mine", await paid("mine", { amount: "10" }), body), 409, "REQUEST_ALREADY_USED");
    assert.equal((await statement("mine")).lines.filter(({ type }: any) => type === "REVERSAL").length, 3);
    assert.equal((await accountOf("mine")).paidTotal.toString(), "10");
  });

  await t.test("a concession is reversed on its own and does not change the balance", async () => {
    const before = (await statement("mine")).lines.at(-1).balance;
    const payment = await paid("mine", { amount: "1000", restAsConcession: "true" });
    let { lines, fee: totals } = await statement("mine");
    const concession = lines.find(({ type }: any) => type === "CONCESSION");
    assert.deepEqual([concession.amount, concession.debit, concession.credit, totals.dues], ["78990", null, null, "0"]);
    assert.equal(lines.find(({ id }: any) => id === payment).concession, "78990", "the screen can warn about it");

    assert.equal((await reverse("admin", "mine", payment)).json.data.dues, "1000", "the concession stays");
    assert.equal((await reverse("admin", "mine", concession.id)).json.data.dues, "79990");
    ({ lines, fee: totals } = await statement("mine"));
    assert.equal(lines.at(-1).particulars, "Reversal of concession");
    assert.deepEqual([lines.at(-1).credit, lines.at(-1).balance, totals.concession], [null, before, "0"]);
    assert.equal(lines.find(({ id }: any) => id === payment).concession, null);
  });

  await t.test("fees, reversals and registration payments cannot be reversed", async () => {
    const { lines } = await statement("mine");
    for (const type of ["FEE", "REVERSAL", "REGISTRATION"]) {
      const line = lines.find((item: any) => item.type === type);
      assert.equal(line.canBeReversed, false, type);
      refused(await reverse("admin", "mine", line.id), 404, "NOT_FOUND");
    }
  });

  await t.test("a cancelled student's statement opens, but nothing in it can be reversed", async () => {
    const entry = (await statement("others")).lines.find(({ type }: any) => type === "PAYMENT");
    const cancel = (data: Record<string, unknown>) => inOrg(orgA, (tx) => tx.student.update({ where: { id: students.others }, data }));
    await cancel({ cancelledAt: new Date(), cancelledById: users.admin.id, cancelReason: "Test" });
    const { student, lines } = await statement("others");
    assert.deepEqual([student.isCancelled, lines.some(({ canBeReversed }: any) => canBeReversed)], [true, false]);
    refused(await reverse("admin", "others", entry.id), 409, "REGISTRATION_CANCELLED");
    await cancel({ cancelledAt: null, cancelledById: null, cancelReason: null });
  });

  await t.test("a lowered fee is a negative line, and a student without a fee has an empty statement", async () => {
    assert.equal((await call("admin", "PUT", path("others", "fee"), fee("40000", "50000"))).status, 200);
    assert.deepEqual(shown((await statement("others")).lines).at(-1), ["Total fee changed", "-10000", null, null, "1000"]);
    const { fee: totals, lines } = await statement("direct");
    assert.deepEqual([totals.totalFee, totals.dues, lines], [null, null, []]);
  });

  await t.test("the last balance is the money received, and the saved totals match the lines", async () => {
    for (const name of ["mine", "others"] as const) {
      const { fee: totals, lines } = await statement(name);
      assert.equal(Number(lines.at(-1).balance), Number(totals.registration) + Number(totals.paid), name);
      const active = (type: string) => lines.reduce((sum: number, line: any) => sum + (line.type === type && !line.reversedOn ? Number(line.amount) : 0), 0);
      assert.deepEqual([Number(totals.paid), Number(totals.concession)], [active("PAYMENT"), active("CONCESSION")], name);
    }
  });
});

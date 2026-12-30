import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { allow, call, fee, inOrg, orgA, paymentBody, request, students, users, type Who } from "./consultancy-test-setup.js";
import { indiaToday } from "./fees.js";
import { lockUtr } from "./utr.js";

const { verifyPayment } = await import("../payments/service.js");
type Name = keyof typeof students;
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("test image")]);
const file = (content: Buffer = PNG, name = "slip.png") => new File([new Uint8Array(content)], name);
const path = (name: Name, rest: string) => `/students/${students[name]}/${rest}`;
const open = async (name: Name) => (await call("admin", "GET", path(name, "payment-form"))).json.data;
const dues = async (name: Name) => (await open(name)).fee.dues;
const entries = (name: Name, type = "PAYMENT") =>
  inOrg<any[]>(orgA, (tx) => tx.consultancyEntry.findMany({ where: { organizationId: orgA, studentId: students[name], type }, orderBy: { receiptNumber: "asc" } }));

test("Cons Fee", async (t) => {
  const storage = useFakeCloudinary(t);
  const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Main", bankAccount: "Test Bank 0001" })).json.data.id;
  const otherLedgerId = (await call("admin", "POST", "/ledgers", { name: "Second" })).json.data.id;
  const pay = async (who: Who, name: Name, fields: Record<string, string | undefined> = {}, files?: File[]) =>
    call(who, "POST", path(name, "payments"), paymentBody({ ledgerId, currentDues: fields.currentDues ?? String(await dues(name)), ...fields }, files));
  const refused = async (result: ReturnType<typeof pay>, status: number, code: string) => {
    const { status: actual, json } = await result;
    assert.deepEqual([actual, json?.error], [status, code], JSON.stringify(json));
    return json.message as string;
  };
  // mine: 90,000 in total, of which 10,000 is the verified registration payment. others: 50,000.
  for (const [name, total] of [["mine", "90000"], ["others", "50000"]] as const)
    assert.equal((await call("admin", "PUT", path(name, "fee"), fee(total, null))).status, 200);

  await t.test("needs both the page and Collect Fee, in an INTERNAL workspace", async () => {
    const paths = ["payment-form", "photo", `payments/${randomUUID()}/files/0`];
    const denied = async (who: Who, headers = {}) => {
      for (const rest of paths) assert.equal((await call(who, "GET", path("mine", rest), undefined, headers)).status, 403, `${who} ${rest}`);
      assert.equal((await call(who, "POST", path("mine", "payments"), new FormData(), headers)).status, 403, who);
    };
    for (const who of ["accounts", "counsellor", "student"] as const) await denied(who);
    await allow("accounts", ["consultancy:receivables"]);
    await denied("accounts");
    await allow("counsellor", ["consultancy:collect", "consultancy:statement"]);
    await denied("counsellor");
    await allow("officer", CONSULTANCY_PERMISSIONS);
    await denied("officer");
    await denied("admin", { "x-test-workspace": "SAAS" });
    await allow("accounts", ["consultancy:collect"]);
    await allow("counsellor", ["consultancy:receivables"]);
    assert.equal((await call("accounts", "GET", path("mine", "payment-form"))).status, 200);
    assert.equal((await call("foreignAdmin", "GET", path("mine", "payment-form"))).status, 404);
    await refused(pay("foreignAdmin", "mine", { currentDues: "80000" }), 404, "NOT_FOUND");
  });

  await t.test("shows the student, the fee and only active ledgers", async () => {
    await call("admin", "PATCH", `/ledgers/${otherLedgerId}`, { isActive: false });
    const form = await open("mine");
    assert.deepEqual(form.student, {
      studentId: students.mine, registrationId: `REG-${students.mine.slice(0, 8)}`, fullName: "Student mine", fatherName: "Father mine",
      country: "Kazakhstan, Russia", college: "Samara University, Kazan University", hasPhoto: false,
    });
    assert.deepEqual(form.fee, { totalFee: "90000", registration: "10000", paid: "0", concession: "0", dues: "80000", chequesPending: "0" });
    assert.deepEqual([form.feeName, form.blocked, form.today, form.now.slice(0, 10), form.receivedBy], ["Consultancy Fee", null, indiaToday(), indiaToday(), "admin"]);
    assert.deepEqual(form.ledgers, [{ id: ledgerId, name: "Main", bankAccount: "Test Bank 0001", company: null }]);
  });

  await t.test("a counsellor cannot open or pay for another counsellor's student", async () => {
    assert.equal((await call("counsellor", "GET", path("mine", "payment-form"))).status, 200);
    for (const name of ["others", "direct"] as const) {
      for (const rest of ["payment-form", "photo", `payments/${randomUUID()}/files/0`])
        assert.equal((await call("counsellor", "GET", path(name, rest))).status, 404, `${name} ${rest}`);
      await refused(pay("counsellor", name, { currentDues: "50000" }, [file()]), 404, "NOT_FOUND");
    }
    assert.equal(storage.files.size, 0, "nothing was uploaded");
  });

  await t.test("saves the payment with its receipt number, and reduces the dues", async () => {
    const { status, json } = await pay("counsellor", "mine", { amount: "1000.50", mode: "UPI", utr: " UTR 1001 ", narration: "First part", paidAt: "2026-08-05T00:15", receivedBy: " Front Desk " }, [file(), file(PNG, "Second.PNG")]);
    assert.equal(status, 201, JSON.stringify(json));
    assert.deepEqual({ ...json.data, entryId: "" }, { entryId: "", receiptNo: "CF-000001", amount: "1000.5", concession: null, fileCount: 2, chequeStatus: null, dues: "78999.5" });
    const [saved] = await entries("mine");
    assert.deepEqual(
      [saved.id, saved.entryDate.toISOString().slice(0, 10), saved.particulars, saved.mode, saved.utr, saved.narration, saved.ledgerId, saved.createdById, saved.receivedBy, saved.paidAt.toISOString()],
      // Just after midnight in India is still the day before in UTC.
      [json.data.entryId, "2026-08-05", "Consultancy Fee", "UPI", "UTR1001", "First part", ledgerId, users.counsellor.id, "Front Desk", "2026-08-04T18:45:00.000Z"],
    );
    const receivable = (await call("admin", "GET", "/receivables")).json.data.find(({ studentId }: any) => studentId === students.mine);
    assert.deepEqual([receivable.paid, receivable.dues], ["11000.5", "78999.5"]);
    const log = await inOrg<any>(orgA, (tx) => tx.auditLog.findFirst({ where: { organizationId: orgA, action: "consultancy.payment_added" } }));
    assert.deepEqual([log.actorUserId, log.recordId, log.metadata.receiptNo, log.metadata.amount], [users.counsellor.id, students.mine, "CF-000001", "1000.50"]);
    assert.ok(!JSON.stringify(log.metadata).includes("UTR1001"));
  });

  await t.test("files are private and need the statement permission and the right student", async () => {
    const [saved] = await entries("mine");
    const at = (index: number | string, name: Name = "mine") => path(name, `payments/${saved.id}/files/${index}`);
    const response = await request("counsellor", "GET", at(1));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
    assert.equal((await request("accounts", "GET", at(0))).status, 403, "Collect Fee alone does not open files");
    await allow("otherCounsellor", ["consultancy:receivables", "consultancy:statement"]);
    assert.equal((await request("otherCounsellor", "GET", at(0))).status, 404);
    assert.equal((await request("foreignAdmin", "GET", at(0))).status, 404);
    for (const wrong of [at(2), at("x"), at(-1), at(0, "others")]) assert.equal((await request("admin", "GET", wrong)).status, 404, wrong);
    assert.ok(saved.fileKeys.every((key: string) => key.startsWith("cloudinary:")));
    const texts = await Promise.all(["/receivables", path("mine", "payment-form")].map(async (url) => (await request("admin", "GET", url)).text()));
    assert.ok(!texts.join().includes("cloudinary"), "the storage location is never sent");
  });

  await t.test("only PDF, JPG and PNG, and at most 5 files", async () => {
    const before = storage.files.size;
    await refused(pay("admin", "mine", {}, [file(Buffer.from("plain text"))]), 415, "INVALID_FILE_TYPE");
    await refused(pay("admin", "mine", {}, [file(PNG, "slip.pdf")]), 415, "INVALID_FILE_TYPE");
    await refused(pay("admin", "mine", {}, Array.from({ length: 6 }, () => file())), 400, "TOO_MANY_FILES");
    assert.equal(storage.files.size, before);
  });

  await t.test("a failed upload saves nothing", async () => {
    const before = [storage.files.size, await dues("mine")];
    storage.failUploads = true;
    assert.ok((await pay("admin", "mine", {}, [file()])).status >= 500);
    storage.failUploads = false;
    assert.deepEqual([storage.files.size, await dues("mine")], before);
    assert.equal((await entries("mine")).length, 1);
  });

  await t.test("a double click saves one payment and keeps one set of files", async () => {
    const before = storage.files.size, requestId = randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => pay("admin", "mine", { requestId, currentDues: "78999.5", amount: "999.50", mode: "CARD", approvalNumber: "CARD1" }, [file()])));
    assert.deepEqual(results.map(({ status }) => status), [201, 201, 201], JSON.stringify(results));
    assert.deepEqual([...new Set(results.map(({ json }) => json.data.receiptNo))], ["CF-000002"]);
    assert.equal(await dues("mine"), "78000");
    assert.equal(storage.files.size, before + 1);
    // Sent once more later, for example after a lost connection.
    assert.equal((await pay("admin", "mine", { requestId, currentDues: "78999.5", amount: "999.50", mode: "CARD", approvalNumber: "CARD1" })).json.data.receiptNo, "CF-000002");
    assert.equal((await entries("mine")).length, 2);
    await refused(pay("admin", "others", { requestId }), 409, "REQUEST_ALREADY_USED");
  });

  await t.test("an amount above the dues is refused", async () => {
    assert.match(await refused(pay("admin", "mine", { amount: "78000.01" }), 409, "AMOUNT_ABOVE_DUES"), /₹78,000/);
    assert.equal(await dues("mine"), "78000");
  });

  await t.test("of two different payments at the same time, only one is saved", async () => {
    const results = await Promise.all(["78000", "70000"].map((amount) => pay("admin", "mine", { amount, currentDues: "78000" }, [file()])));
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409], JSON.stringify(results));
    assert.equal(results.find(({ status }) => status === 409)!.json.error === "DUES_CHANGED" || results.find(({ status }) => status === 409)!.json.error === "NOTHING_DUE", true);
    const left = Number(await dues("mine"));
    assert.ok(left === 0 || left === 8000, String(left));
    // Raise the total again, so that 50,000 is due for the next tests.
    const total = (await open("mine")).fee.totalFee;
    assert.equal((await call("admin", "PUT", path("mine", "fee"), fee(String(Number(total) + 50000 - left), total))).status, 200);
    assert.equal(await dues("mine"), "50000");
  });

  await t.test("payments of two students at the same time get different receipt numbers", async () => {
    const results = await Promise.all((["mine", "others"] as const).map((name) => pay("admin", name, { currentDues: "50000" })));
    assert.deepEqual(results.map(({ json }) => json.data?.receiptNo).sort(), ["CF-000004", "CF-000005"], JSON.stringify(results));
  });

  await t.test("a UTR can be used once, whatever its spaces and capitals", async () => {
    for (const utr of ["UTR1001", "utr1001", " utr 10 01 "])
      await refused(pay("admin", "others", { mode: "BANK_TRANSFER", utr }), 409, "UTR_ALREADY_USED");
    const before = storage.files.size;
    const together = await Promise.all((["mine", "others"] as const).map((name) => pay("admin", name, { mode: "UPI", utr: "SAME-1", currentDues: "49000" }, [file()])));
    assert.deepEqual(together.map(({ status }) => status).sort(), [201, 409], JSON.stringify(together));
    assert.equal(together.find(({ status }) => status === 409)!.json.error, "UTR_ALREADY_USED");
    assert.equal(storage.files.size, before + 1, "the refused payment left no file");
  });

  await t.test("a UTR of a registration payment is refused here, and the other way round", async () => {
    await inOrg(orgA, (tx) => tx.payment.updateMany({ where: { organizationId: orgA, studentId: students.mine, status: "VERIFIED" }, data: { utr: "Reg 777" } }));
    assert.match(await refused(pay("admin", "others", { mode: "UPI", utr: "REG777" }), 409, "UTR_ALREADY_USED"), /registration payment/);

    await allow("accounts", ["payments:verify"]);
    const paymentId = randomUUID();
    await inOrg(orgA, (tx) => tx.payment.create({ data: { id: paymentId, organizationId: orgA, studentId: students.direct, stage: "REGISTRATION", amount: 500, proofFileKey: "test", attemptNo: 1, status: "PENDING" } }));
    const approve = (utr: string) => verifyPayment({ organizationId: orgA, paymentId, actorUserId: users.accounts.id, decision: "VERIFIED", utr, amountPaid: 500 });
    await assert.rejects(approve(" utr 1001 "), { status: 409, message: /consultancy payment/ });

    // A Cons Fee payment that is just being saved is waited for.
    let approval: Promise<unknown> | undefined;
    await inOrg(orgA, async (tx) => {
      await lockUtr(tx, orgA, "LATE-1");
      approval = approve("late-1");
      approval.catch(() => undefined);
      await tx.consultancyEntry.create({ data: { id: randomUUID(), organizationId: orgA, studentId: students.others, type: "PAYMENT", entryDate: new Date("2026-08-01"), particulars: "Consultancy Fee", amount: 1, mode: "UPI", utr: "LATE-1", ledgerId, receiptNumber: 900, requestId: randomUUID(), createdById: users.admin.id } });
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    await assert.rejects(approval!, { status: 409, message: /consultancy payment/ });
    const { status } = await inOrg<any>(orgA, (tx) => tx.payment.findUnique({ where: { id: paymentId } }));
    assert.equal(status, "PENDING");
  });

  await t.test("a concession needs its own permission", async () => {
    const before = await open("mine");
    await refused(pay("accounts", "mine", { restAsConcession: "true" }), 403, "FORBIDDEN");
    assert.deepEqual((await open("mine")).fee, before.fee);
    assert.equal((await entries("mine", "CONCESSION")).length, 0);

    await allow("accounts", ["consultancy:concession"]);
    const { status, json } = await pay("accounts", "mine", { restAsConcession: "true", amount: "0.75" });
    assert.equal(status, 201, JSON.stringify(json));
    const concession = String(Number(before.fee.dues) - 0.75);
    assert.deepEqual([json.data.concession, json.data.dues], [concession, "0"]);
    const [entry] = await entries("mine", "CONCESSION");
    assert.deepEqual([String(entry.amount), entry.createdById, entry.receiptNumber], [concession, users.accounts.id, null]);
    const log = await inOrg<any>(orgA, (tx) => tx.auditLog.findFirst({ where: { organizationId: orgA, action: "consultancy.concession_given" } }));
    assert.deepEqual([log.actorUserId, log.recordId], [users.accounts.id, students.mine]);
    assert.equal((await open("mine")).blocked.code, "NOTHING_DUE");
    await refused(pay("admin", "mine", { amount: "1" }), 409, "NOTHING_DUE");
  });

  await t.test("wrong input is refused with a message", async () => {
    const tomorrow = new Date(new Date(indiaToday()).getTime() + 86_400_000).toISOString().slice(0, 10);
    const cases: Array<[Record<string, string | undefined>, RegExp]> = [
      [{ paidAt: `${tomorrow}T00:00` }, /future/], [{ paidAt: "2026-02-30T10:00" }, /date/], [{ paidAt: "2026-02-20" }, /time/], [{ paidAt: undefined }, /date/],
      [{ amount: "0" }, /amount/], [{ amount: "-5" }, /amount/], [{ amount: "1.234" }, /amount/], [{ amount: "1e3" }, /amount/], [{ amount: undefined }, /amount/],
      [{ mode: "ONLINE" }, /mode/], [{ mode: "RAZORPAY" }, /mode/], [{ ledgerId: undefined }, /account/],
      [{ receivedBy: " " }, /who took/], [{ narration: undefined }, /narration/],
      ...["UPI", "BANK_TRANSFER"].map((mode): [Record<string, string>, RegExp] => [{ mode, utr: "  " }, /UTR/]),
      [{ narration: "x".repeat(501) }, /500/], [{ requestId: "1" }, /Refresh/], [{ organizationId: orgA }, /Check the form/],
    ];
    for (const [fields, message] of cases) assert.match(await refused(pay("admin", "others", fields), 400, "VALIDATION_ERROR"), message, JSON.stringify(fields));
  });

  await t.test("a deactivated ledger takes no new payment but stays on old ones", async () => {
    await refused(pay("admin", "others", { ledgerId: otherLedgerId }), 409, "LEDGER_NOT_ACTIVE");
    await refused(pay("admin", "others", { ledgerId: randomUUID() }), 409, "LEDGER_NOT_ACTIVE");
    const before = await entries("others");
    assert.equal((await call("admin", "PATCH", `/ledgers/${ledgerId}`, { isActive: false })).status, 200);
    await refused(pay("admin", "others"), 409, "LEDGER_NOT_ACTIVE");
    assert.deepEqual((await open("others")).ledgers, []);
    assert.deepEqual(await entries("others"), before);
    assert.ok((await call("admin", "GET", "/ledgers")).json.data.find(({ id }: any) => id === ledgerId).paymentCount > 0);
    await call("admin", "PATCH", `/ledgers/${ledgerId}`, { isActive: true });
  });

  await t.test("no payment for a cancelled student, without a fee, or while a registration payment is open", async () => {
    await refused(pay("admin", "cancelled", { currentDues: "1" }), 409, "REGISTRATION_CANCELLED");
    await refused(pay("admin", "direct", { currentDues: "1" }), 409, "FEE_NOT_ADDED");
    const paymentId = randomUUID(), linkId = randomUUID();
    await inOrg(orgA, (tx) => tx.payment.create({ data: { id: paymentId, organizationId: orgA, studentId: students.others, stage: "REGISTRATION", amount: 500, proofFileKey: "test", attemptNo: 1, status: "PENDING" } }));
    assert.equal((await open("others")).blocked.code, "PAYMENT_PROOF_UNDER_REVIEW");
    await refused(pay("admin", "others"), 409, "PAYMENT_PROOF_UNDER_REVIEW");
    await inOrg(orgA, async (tx) => {
      await tx.payment.update({ where: { id: paymentId }, data: { status: "REJECTED" } });
      await tx.paymentLink.create({ data: { id: linkId, organizationId: orgA, studentId: students.others, stage: "REGISTRATION", amount: 500, status: "ACTIVE", expiresAt: new Date(Date.now() + 60_000), createdById: users.admin.id } });
    });
    await refused(pay("admin", "others"), 409, "PAYMENT_LINK_ACTIVE");
    await inOrg(orgA, (tx) => tx.paymentLink.update({ where: { id: linkId }, data: { status: "CANCELLED" } }));
    assert.equal((await pay("admin", "others")).status, 201);
  });

  await t.test("the student's photo is shown when there is one", async () => {
    assert.equal((await request("admin", "GET", path("mine", "photo"))).status, 404);
    storage.files.set("crm/test/photo", PNG);
    await inOrg(orgA, async (tx) => {
      const docTypeId = randomUUID();
      await tx.lookupValue.create({ data: { id: docTypeId, organizationId: orgA, category: "DOCUMENT_TYPE", code: "PASSPORT_SIZE_PHOTO", label: "Photo" } });
      await tx.studentDocument.create({ data: { id: randomUUID(), organizationId: orgA, studentId: students.mine, docTypeId, kind: "UPLOAD", version: 1, storageProvider: "CLOUDINARY", cloudinaryPublicId: "crm/test/photo", cloudinaryResourceType: "image", cloudinaryFormat: "png", fileName: "photo.png", mimeType: "image/png" } });
    });
    assert.equal((await open("mine")).student.hasPhoto, true);
    const response = await request("counsellor", "GET", path("mine", "photo"));
    assert.deepEqual([response.status, Buffer.from(await response.arrayBuffer())], [200, PNG]);
  });

  await t.test("the totals equal the sum of the entries, and every receipt number is used once", async () => {
    for (const name of ["mine", "others"] as const) {
      const sum = (rows: any[]) => rows.reduce((total, { amount }) => total + Number(amount), 0);
      // The payment with receipt 900 was written directly by a test above.
      const paid = (await entries(name)).filter(({ receiptNumber }: any) => receiptNumber !== 900);
      const { fee: totals } = await open(name);
      assert.deepEqual([Number(totals.paid), Number(totals.concession)], [sum(paid), sum(await entries(name, "CONCESSION"))], name);
    }
    const receipts = [...(await entries("mine")), ...(await entries("others"))].map(({ receiptNumber }) => receiptNumber).filter((number) => number !== 900).sort((a, b) => a - b);
    assert.deepEqual(receipts, receipts.map((_, index) => index + 1), "no gaps, although many payments were refused");
  });
});

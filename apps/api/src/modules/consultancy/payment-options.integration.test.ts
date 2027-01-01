import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { call, fee, inOrg, orgA, orgB, paymentBody, students, users } from "./consultancy-test-setup.js";

const [{ seedAdmissionLookups }, dropdowns] = await Promise.all([import("../admissions/lookup-seed.js"), import("../dropdowns/service.js")]);
type Fields = Record<string, string | undefined>;
const path = (rest: string) => `/students/${students.mine}/${rest}`;
const data = async (route: string) => {
  const { status, json } = await call("admin", "GET", route);
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
const refused = ({ status, json }: Awaited<ReturnType<typeof call>>, expected: number, code: string) => {
  assert.deepEqual([status, json?.error], [expected, code], JSON.stringify(json));
  return json.message as string;
};
const line = async (id: string) => (await data(path("statement"))).lines.find((item: any) => item.id === id);
const entry = (id: string) => inOrg<any>(orgA, (tx) => tx.consultancyEntry.findUniqueOrThrow({ where: { id } }));
const dues = async () => Number((await data(path("payment-form"))).fee.dues);
const actor = (organizationId: string) => ({ organizationId, userId: organizationId === orgA ? users.admin.id : users.foreignAdmin.id });
type Mode = { id: string; code: string; label: string };
const add = async (label: string, worksLike: string, organizationId = orgA): Promise<Mode> =>
  (await dropdowns.addOption(actor(organizationId), "payment-mode", { label, worksLike })).options.find((option) => option.label === label)!;

test("added payment modes", async (t) => {
  const storage = useFakeCloudinary(t);
  // Before the workspace has its own list, the form gets none and saves as always.
  assert.deepEqual((await data(path("payment-form"))).modes, []);
  for (const organizationId of [orgA, orgB]) await inOrg(organizationId, (tx) => seedAdmissionLookups(tx, organizationId));
  // The shared clean-up removes the options before the payments that use them.
  t.after(() => inOrg(orgA, async (tx) => {
    await tx.consultancyEntry.deleteMany({ where: { organizationId: orgA, type: "REVERSAL" } });
    await tx.consultancyEntry.deleteMany({ where: { organizationId: orgA } });
  }));
  await inOrg(orgA, (tx) => tx.student.update({ where: { id: students.mine }, data: { userId: users.student.id } }));
  const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Main" })).json.data.id;
  assert.equal((await call("admin", "PUT", path("fee"), fee("90000", null))).status, 200);
  const pay = async (fields: Fields = {}, files?: File[]) =>
    call("admin", "POST", path("payments"), paymentBody({ ledgerId, currentDues: String((await data(path("payment-form"))).fee.dues), ...fields }, files));
  const paid = async (...args: Parameters<typeof pay>) => {
    const { status, json } = await pay(...args);
    assert.equal(status, 201, JSON.stringify(json));
    return json.data.entryId as string;
  };
  const portal = async (id: string) => (await call("student", "GET", "/api/student/me/payments")).json.data.payments.find((row: any) => row.id === id);

  await t.test("the built-in modes work as before", async () => {
    assert.deepEqual((await data(path("payment-form"))).modes.map(({ code, label, isActive }: any) => [code, label, isActive]),
      [["CASH", "Cash", true], ["UPI", "UPI", true], ["BANK_TRANSFER", "Bank Transfer", true], ["CHEQUE", "Cheque", true], ["CARD", "Card", true]]);
    const id = await paid({ mode: "BANK_TRANSFER" });
    assert.deepEqual([(await line(id)).mode, (await line(id)).modeName, (await entry(id)).modeOptionId, (await portal(id)).mode], ["BANK_TRANSFER", "Bank Transfer", null, "Bank Transfer"]);
  });

  await t.test("an added mode needs the details and the proof of the one it works like", async () => {
    const phonePe = await add("PhonePe", "UPI"), files = storage.files.size;
    const chosen = { mode: "UPI", modeOption: phonePe.code };
    refused(await pay({ ...chosen, utr: "" }), 400, "VALIDATION_ERROR");
    assert.match(refused(await pay(chosen, []), 400, "FILE_REQUIRED"), /screenshot/);
    refused(await pay({ ...chosen, senderName: "Someone" }), 400, "VALIDATION_ERROR");
    assert.equal(storage.files.size, files);
    const id = await paid({ ...chosen, utr: "PHONEPE-1" });
    const { mode, modeOptionId, utr } = await entry(id);
    assert.deepEqual([mode, modeOptionId, utr], ["UPI", phonePe.id, "PHONEPE-1"]);
    assert.deepEqual([(await line(id)).mode, (await line(id)).modeName, (await portal(id)).mode], ["UPI", "PhonePe", "PhonePe"]);
    // The same UTR cannot be used again, under any mode.
    for (const fields of [{ mode: "UPI" }, chosen, { mode: "BANK_TRANSFER" }]) refused(await pay({ ...fields, utr: "PHONEPE-1" }), 409, "UTR_ALREADY_USED");
    const [log] = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, action: "consultancy.payment_added", metadata: { path: ["entryId"], equals: id } } }));
    assert.deepEqual([log.metadata.mode, log.metadata.modeOption], ["UPI", phonePe.code]);
  });

  await t.test("a mode that works like Cheque counts only after it is cleared", async () => {
    const draft = await add("Demand Draft", "CHEQUE"), before = await dues();
    const id = await paid({ mode: "CHEQUE", modeOption: draft.code, amount: "2000" });
    assert.deepEqual([await dues(), (await line(id)).modeName, (await line(id)).cheque.status], [before, "Demand Draft", "PENDING"]);
    refused(await pay({ mode: "CHEQUE", modeOption: draft.code, restAsConcession: "true" }), 400, "VALIDATION_ERROR");
    assert.equal((await call("admin", "PATCH", path(`payments/${id}/cheque`), { status: "CLEARED" })).status, 200);
    assert.equal(await dues(), before - 2000);
  });

  await t.test("a mode that is unknown, of another workspace or of another kind is refused and nothing is saved", async () => {
    const [phonePe] = (await data(path("payment-form"))).modes.filter(({ label }: Mode) => label === "PhonePe");
    const foreign = await add("Foreign Pay", "UPI", orgB), before = await dues(), files = storage.files.size;
    for (const fields of [
      { mode: "CASH", modeOption: phonePe.code }, { mode: "BANK_TRANSFER", modeOption: phonePe.code }, { mode: "UPI", modeOption: "CUSTOM_0000000000000000" },
      { mode: "UPI", modeOption: foreign.code }, { mode: "UPI", modeOption: "UPI" },
    ]) refused(await pay(fields), 409, "MODE_NOT_ACTIVE");
    refused(await pay({ mode: "UPI", modeOption: "" }), 400, "VALIDATION_ERROR");
    refused(await pay({ mode: phonePe.code }), 400, "VALIDATION_ERROR");
    refused(await pay({ mode: "UPI", modeOptionId: phonePe.id ?? "x" }), 400, "VALIDATION_ERROR");
    assert.deepEqual([await dues(), storage.files.size], [before, files]);
  });

  await t.test("a switched-off mode stays on its payments and cannot be chosen again", async () => {
    const gpay = await add("GPay", "UPI"), id = await paid({ mode: "UPI", modeOption: gpay.code });
    await dropdowns.renameOption(actor(orgA), "payment-mode", gpay.id, "Google Pay");
    await dropdowns.setOptionActive(actor(orgA), "payment-mode", gpay.id, false);
    refused(await pay({ mode: "UPI", modeOption: gpay.code }), 409, "MODE_NOT_ACTIVE");
    assert.deepEqual([(await line(id)).modeName, (await portal(id)).mode, (await entry(id)).modeOptionId], ["Google Pay", "Google Pay", gpay.id]);
    await assert.rejects(dropdowns.deleteOption(actor(orgA), "payment-mode", gpay.id), { reason: "OPTION_IN_USE" });
    // The entry can still be reversed.
    assert.equal((await call("admin", "POST", path(`entries/${id}/reversal`), { reason: "Wrong entry.", requestId: randomUUID() })).status, 201);
    assert.equal((await line(id)).modeName, "Google Pay");
  });
});

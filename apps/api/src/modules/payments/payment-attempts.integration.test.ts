import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import type { OrderGateway, OrderPayment } from "./razorpay-orders.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken, env }, { prisma }, { ApiError, errorHandler }, { paymentsRouter }, { studentRouter }, { studentStaffRouter }, attempts, { sweepPaymentAttempts }, { createIntegrationWebhookRouter }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("../../lib/errors.js"),
  import("./routes.js"),
  import("../student/routes.js"),
  import("../student/staff-routes.js"),
  import("./attempt-service.js"),
  import("./link-worker.js"),
  import("../integrations/routes.js"),
]);
// No test reaches Razorpay. The keys only make the account count as set up.
Object.assign(env, { RAZORPAY_KEY_ID: "rzp_test_unit", RAZORPAY_KEY_SECRET: "unit" });
// Payment decisions can never be deleted, so this one record is not written. Everything else is real.
const originalTransaction = (prisma as any).$transaction;
(prisma as any).$transaction = (run: any, options: any) => typeof run !== "function"
  ? originalTransaction.call(prisma, run, options)
  : originalTransaction.call(prisma, (tx: any) => run(new Proxy(tx, { get: (target, key) => key === "paymentVerification" ? { create: async () => ({}) } : target[key] })), options);

const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const orgA = randomUUID(), orgB = randomUUID();
const user = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"), accounts: user(orgA, "ACCOUNTS"), counsellor: user(orgA, "COUNSELLOR"), officer: user(orgA, "ADMISSION"),
  foreignAccounts: user(orgB, "ACCOUNTS"),
};
type Who = keyof typeof users;
const cookies = new Map<string, string>();
const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

/** Stands in for Razorpay. `orders` holds what it would report for each order. */
const orders = new Map<string, OrderPayment[]>();
const gateway: OrderGateway & { isDown: boolean } = {
  isDown: false,
  create: async ({ receipt }) => {
    if (gateway.isDown) throw new ApiError(502, "PAYMENT_SERVICE_UNAVAILABLE", "down");
    orders.set(`order_${receipt}`, []);
    return { id: `order_${receipt}` };
  },
  payments: async (id) => orders.get(id) ?? [],
};
let paymentCount = 0;
const report = (orderId: string, status: string, amount: number, extra: Partial<OrderPayment> = {}) => {
  const payment: OrderPayment = { id: `pay_${orgA.slice(0, 8)}_${(paymentCount += 1)}`, order_id: orderId, status, amount: Math.round(amount * 100), currency: "INR", created_at: Math.floor(Date.now() / 1000) + 1, error_description: status === "failed" ? "Bank declined" : null, error_reason: null, ...extra };
  orders.set(orderId, [...(orders.get(orderId) ?? []).filter(({ id }) => id !== payment.id), payment]);
  return payment;
};

const secret = "attempts-secret";
const app = express();
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
  next();
});
app.use("/api/webhooks", createIntegrationWebhookRouter({ razorpayWebhookSecret: secret, razorpay: {
  findOrder: (id) => attempts.findOrganizationByOrder(id, async () => [orgB, orgA]),
  syncOrder: (organizationId, orderId) => attempts.syncOrder(organizationId, orderId, { gateway }), logCode: () => undefined,
} }));
app.use(express.json());
app.use(cookieParser());
app.use("/api/student", studentRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/payments", paymentsRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const root = `http://127.0.0.1:${address.port}/api`;
const send = async (userId: string, path: string, method = "GET", body?: unknown) => {
  const response = await fetch(`${root}${path}`, {
    method, headers: { Cookie: cookies.get(userId)!, ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  });
  return { status: response.status, json: (await response.json().catch(() => null)) as any };
};
const call = (who: Who, path: string, method?: string, body?: unknown) => send(users[who].id, `/organization/payments${path}`, method, body);
const webhook = async (event: string, orderId: string) => {
  const body = JSON.stringify({ event, payload: { payment: { entity: { id: "pay_any", order_id: orderId } } } });
  return (await fetch(`${root}/webhooks/razorpay`, { method: "POST", headers: { "X-Razorpay-Signature": createHmac("sha256", secret).update(body).digest("hex") }, body })).status;
};

let place = { branchId: "", stateId: "" }, countryId = "", collegeId = "", phone = 0;
const signIn = async (tx: any, member: { id: string; organizationId: string; role: string }) => {
  const familyId = randomUUID();
  await tx.user.create({ data: { id: member.id, organizationId: member.organizationId, email: `${member.id}@test.invalid`, name: member.role, role: member.role, status: "ACTIVE", mustChangePassword: false } });
  await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
  cookies.set(member.id, `crm_access=${encodeURIComponent(accessToken({ userId: member.id, organizationId: member.organizationId, role: member.role as never, sessionId: familyId }))}`);
};
const addStudent = (options: { formSaved?: boolean; withCollege?: boolean } = {}) => inOrg(orgA, async (tx) => {
  const id = randomUUID(), member = user(orgA, "STUDENT"), leadId = randomUUID();
  await signIn(tx, member);
  await tx.lead.create({ data: { id: leadId, organizationId: orgA, ownerId: users.counsellor.id, assignedToId: users.counsellor.id, name: "Student", phone: `92${String((phone += 1)).padStart(8, "0")}`, ...place } });
  await tx.student.create({ data: { id, organizationId: orgA, userId: member.id, leadId, ...place, fullName: `Student ${id.slice(0, 6)}`, phone: "9000000000", registrationNo: id, registrationId: id, declarationAcceptedAt: options.formSaved === false ? null : new Date() } });
  if (options.withCollege) await tx.collegeApplication.create({ data: { organizationId: orgA, studentId: id, collegeId, preference: 1, slug: `pay-${id}` } });
  return { id, userId: member.id, actor: { organizationId: orgA, userId: member.id } };
});
type Student = Awaited<ReturnType<typeof addStudent>>;
const start = (student: Student, amount: number) => attempts.startPayment(student.actor, amount, gateway);
const retry = (student: Student, id: string, option: "SAME" | "OTHER") => attempts.retryPayment(student.actor, id, option, gateway);
const state = (student: Student) => attempts.getRegistrationPayment(student.actor);
const sync = (orderId: string, now?: Date) => attempts.syncOrder(orgA, orderId, { gateway, now });
const reasonIs = (reason: string) => (error: unknown) => error instanceof ApiError && error.reason === reason;
const orderOf = (view: Awaited<ReturnType<typeof state>>) => view.attempts[0]!.checkout!.orderId;
const records = (student: Student) => inOrg(orgA, async (tx) => ({
  payments: await tx.payment.findMany({ where: { studentId: student.id }, orderBy: { attemptNo: "asc" } }),
  attempts: await tx.paymentAttempt.findMany({ where: { studentId: student.id }, orderBy: { createdAt: "asc" } }),
  completedAt: (await tx.student.findUnique({ where: { id: student.id } })).registrationCompletedAt as Date | null,
  assignedTo: (await tx.collegeApplication.findFirst({ where: { studentId: student.id } }))?.assignedToId ?? null,
  notices: await tx.notification.findMany({ where: { payload: { path: ["studentId"], equals: student.id } }, select: { userId: true, type: true, payload: true } }) as Array<{ userId: string; type: string; payload: { message: string } }>,
  updates: await tx.studentUpdate.findMany({ where: { studentId: student.id }, orderBy: { createdAt: "asc" }, select: { title: true } }),
}));
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("receipt")]);
const proof = (utr: string, name = "receipt.png") => {
  const form = new FormData();
  form.set("utr", utr);
  form.set("paidOn", new Date().toISOString().slice(0, 10));
  form.set("file", new File([new Uint8Array(PNG)], name));
  return form;
};
const submit = (student: Student, attemptId: string, utr: string) => send(student.userId, `/student/me/registration-payment/${attemptId}/proof`, "POST", proof(utr));

/** Switches every account off, then sets the ones a test needs, in this order. */
const accountIds = { razorpay: "", bankOne: "", bankTwo: "" };
type AccountName = keyof typeof accountIds;
const useAccounts = (...settings: Array<[AccountName, number]>) => inOrg(orgA, async (tx) => {
  // Earlier payments must not use up the limits of the next test.
  await tx.paymentAttempt.updateMany({ where: { organizationId: orgA }, data: { countedOn: new Date("2026-01-01") } });
  await tx.paymentAttempt.updateMany({ where: { organizationId: orgA, status: { in: ["STARTED", "PROCESSING"] } }, data: { status: "CLOSED" } });
  await tx.paymentReceivingAccount.updateMany({ where: { organizationId: orgA }, data: { isActive: false } });
  for (const [index, [name, dailyLimit]] of settings.entries())
    await tx.paymentReceivingAccount.update({ where: { id: accountIds[name] }, data: { dailyLimit, isActive: true, sortOrder: index + 1 } });
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["notification", "auditLog", "studentUpdate", "collegeApplicationAssignmentHistory", "collegeApplication", "paymentAttempt", "paymentReceivingAccount", "paymentProof", "payment", "student", "lead", "employeeCollegeAccess", "college", "lookupValue", "branch", "roleGrant", "userPermission", "refreshToken", "user"])
        await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  // Another test running at the same time may have picked this state. Wait until it has cleaned up.
  for (let attempt = 1; countryId; attempt += 1)
    try {
      await inOrg(orgA, async (tx) => {
        await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.delete({ where: { id: countryId } });
      });
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  await client.$disconnect();
  await prisma.$disconnect();
});

test("registration fee in parts", async (t) => {
  useFakeCloudinary(t);
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `attempts-${organizationId}`, workspaceType: "SAAS" } });
      for (const member of Object.values(users).filter((item) => item.organizationId === organizationId)) await signIn(tx, member);
      // As in the default roles.
      for (const [role, permission] of [["ACCOUNTS", "payments:write"], ["ACCOUNTS", "payments:verify"], ["CRM_ORGANIZATION_ADMIN", "payments:write"], ["CRM_ORGANIZATION_ADMIN", "payments:read"], ["COUNSELLOR", "students:write"], ["COUNSELLOR", "students:read"]])
        await tx.roleGrant.create({ data: { id: randomUUID(), organizationId, role, permission, scope: "ALL" } });
      for (const code of ["VERIFIED", "REJECTED"]) await tx.lookupValue.create({ data: { organizationId, category: "payment.verification_decision", code, label: code } });
    });
  await inOrg(orgA, async (tx) => {
    countryId = (await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } })).id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZX" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `P-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    place = { branchId, stateId: state.id };
    collegeId = (await tx.college.create({ data: { organizationId: orgA, name: "College", city: "Test", country: "Test" } })).id;
    await tx.employeeCollegeAccess.create({ data: { organizationId: orgA, collegeId, employeeId: users.officer.id } });
  });

  await t.test("only people with payments:write manage the receiving accounts, in their own organization", async () => {
    const listed = await call("accounts", "/accounts");
    assert.deepEqual(listed.json.data.map(({ kind, isActive, dailyLimit }: any) => [kind, isActive, dailyLimit]), [["RAZORPAY", false, null]], "Razorpay is there, but off");
    accountIds.razorpay = listed.json.data[0].id;
    const bank = { name: "HDFC Main", accountHolder: "Test Holder", bankName: "HDFC", accountNumber: "1234 5678 90", ifsc: "hdfc0001234", dailyLimit: 50_000, isActive: true };
    const added = await call("accounts", "/accounts", "POST", bank);
    assert.equal(added.status, 201, JSON.stringify(added.json));
    assert.deepEqual([added.json.data.accountNumber, added.json.data.ifsc], ["1234567890", "HDFC0001234"]);
    accountIds.bankOne = added.json.data.id;
    accountIds.bankTwo = (await call("admin", "/accounts", "POST", { name: "UPI Two", upiId: "test.two@bank", dailyLimit: 50_000, isActive: true })).json.data.id;

    for (const body of [{ ...bank, upiId: "x" }, { ...bank, ifsc: "123" }, { ...bank, dailyLimit: 0 }, { ...bank, name: " " }, { ...bank, organizationId: orgB }, { name: "No way to pay", dailyLimit: 10, isActive: true }])
      assert.equal((await call("accounts", "/accounts", "POST", body)).status, 400, JSON.stringify(body));
    assert.equal((await call("accounts", "/accounts", "POST", { ...bank, name: "Same again" })).status, 409, "the same bank account twice would have its limit twice");
    const own = accountIds.bankOne, change = { dailyLimit: 1 };
    assert.equal((await call("accounts", `/accounts/${accountIds.razorpay}`, "PATCH", { name: "Other" })).status, 400);
    assert.equal((await call("accounts", `/accounts/${accountIds.razorpay}`, "PATCH", { isActive: true })).status, 400, "no daily limit yet");
    assert.equal((await call("accounts", `/accounts/${own}`, "PATCH", { accountNumber: "" })).status, 400, "it is on, so it must stay payable");
    for (const [path, method, body] of [["/accounts", "GET", undefined], ["/accounts", "POST", bank], [`/accounts/${own}`, "PATCH", change], ["/accounts/order", "PUT", { accountIds: [own] }], [`/accounts/${own}/qr`, "GET", undefined]] as const)
      assert.equal((await call("counsellor", path, method, body)).status, 403, `${method} ${path}`);
    assert.equal((await call("counsellor", "/attempts")).status, 403);
    assert.equal((await call("foreignAccounts", `/accounts/${own}`, "PATCH", change)).status, 404);
    assert.equal((await call("foreignAccounts", `/accounts/${own}/qr`)).status, 404);
    assert.equal((await call("foreignAccounts", "/accounts")).json.data.length, 1, "only its own Razorpay account");
    const student = await addStudent();
    assert.equal((await send(student.userId, "/organization/payments/accounts")).status, 403);

    assert.equal((await call("accounts", "/accounts/order", "PUT", { accountIds: [own] })).status, 409, "every account must be named");
    const order = [accountIds.bankTwo, own, accountIds.razorpay];
    assert.deepEqual((await call("accounts", "/accounts/order", "PUT", { accountIds: order })).json.data.map(({ id }: any) => id), order);
    const qr = new FormData();
    qr.set("file", new File([new Uint8Array(PNG)], "qr.png"));
    assert.equal((await call("accounts", `/accounts/${own}/qr`, "PUT", qr)).status, 200);
    const audits = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { recordType: "PaymentReceivingAccount" } }));
    assert.ok(audits.length >= 4);
    assert.equal(JSON.stringify(audits).includes("1234567890"), false, "no account number in the audit log");
  });

  await t.test("a payment needs a saved form, a valid amount and an account that is on", async () => {
    await useAccounts(["razorpay", 100_000]);
    const unsaved = await addStudent({ formSaved: false });
    await assert.rejects(start(unsaved, 100), reasonIs("FORM_NOT_SAVED"));
    const student = await addStudent();
    const path = "/student/me/registration-payment";
    for (const body of [{}, { amount: 0 }, { amount: 0.5 }, { amount: 20_000.01 }, { amount: 10.001 }, { amount: "100" }, { amount: 100, accountId: accountIds.bankOne }])
      assert.equal((await send(student.userId, path, "POST", body)).status, 400, JSON.stringify(body));
    assert.equal((await send(users.accounts.id, path)).status, 403, "staff have no fee of their own");
    const other = await addStudent();
    const view = await start(student, 100);
    assert.deepEqual([view.attempts[0]!.checkout?.key, view.attempts[0]!.checkout?.amount], ["rzp_test_unit", 10_000]);
    await assert.rejects(attempts.checkPayment(other.actor, view.attempts[0]!.id, gateway), reasonIs("NOT_FOUND"));
    await assert.rejects(attempts.checkPayment({ organizationId: orgB, userId: student.userId }, view.attempts[0]!.id, gateway), reasonIs("NOT_FOUND"));
    await useAccounts();
    await assert.rejects(start(other, 100), reasonIs("PAYMENTS_UNAVAILABLE"));
  });

  await t.test("parts add up to 20,000, the next steps open only then, and repeated reports count once", async () => {
    await useAccounts(["razorpay", 100_000]);
    const student = await addStudent({ withCollege: true });
    const first = await start(student, 5_000.5);
    assert.deepEqual(first.fee, { limit: 20_000, paid: 0, pending: 5_000.5, remaining: 14_999.5, excess: 0, refunded: 0 });
    const orderId = orderOf(first);
    report(orderId, "captured", 5_000.5);
    assert.deepEqual(await Promise.all([webhook("payment.captured", orderId), webhook("order.paid", orderId), webhook("payment.captured", orderId)]), [200, 200, 200]);
    await Promise.all([sync(orderId), attempts.checkPayment(student.actor, first.attempts[0]!.id, gateway)]);
    let saved = await records(student);
    assert.equal(saved.payments.length, 1, "one payment, however often it is reported");
    assert.deepEqual([saved.completedAt, saved.assignedTo], [null, null], "a part opens nothing");
    assert.deepEqual((await state(student)).fee, { limit: 20_000, paid: 5_000.5, pending: 0, remaining: 14_999.5, excess: 0, refunded: 0 });
    assert.match(saved.notices.find(({ userId }) => userId === student.userId)!.payload.message, /5,000\.5 received.*14,999\.5 is left/);
    assert.equal((await send(users.counsellor.id, `/organization/students/${student.id}`)).json.data.registrationPaid, false);

    await assert.rejects(start(student, 15_000), reasonIs("ABOVE_REGISTRATION_FEE"));
    const second = await start(student, 14_999.5);
    report(orderOf(second), "captured", 14_999.5);
    assert.equal(await webhook("payment.captured", orderOf(second)), 200);
    saved = await records(student);
    assert.ok(saved.completedAt);
    assert.equal(saved.assignedTo, users.officer.id);
    assert.deepEqual(saved.updates.map(({ title }: any) => title), ["Registration payment received", "Registration done"]);
    assert.equal(saved.notices.filter(({ userId, type }) => userId === users.accounts.id && type === "payment.online_received").length, 2);
    assert.equal(saved.notices.filter(({ type }) => type === "admission.application_assigned").length, 1);
    await assert.rejects(start(student, 1), reasonIs("ABOVE_REGISTRATION_FEE"));
    const details = (await send(users.counsellor.id, `/organization/students/${student.id}`)).json.data;
    assert.deepEqual([details.registrationPaid, details.registrationFee.paid], [true, 20_000]);
  });

  await t.test("payments started at the same moment cannot pass the student's fee or an account's limit", async () => {
    await useAccounts(["razorpay", 100_000]);
    const student = await addStudent();
    const results = await Promise.allSettled([start(student, 12_000), start(student, 12_000), start(student, 12_000)]);
    assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
    assert.equal((await state(student)).fee.pending, 12_000);

    await useAccounts(["razorpay", 15_000], ["bankOne", 10_000]);
    const three = [await addStudent(), await addStudent(), await addStudent()];
    const race = await Promise.allSettled(three.map((item) => start(item, 10_000)));
    const names = race.flatMap((result) => (result.status === "fulfilled" ? [result.value.attempts[0]!.account] : [])).sort();
    assert.deepEqual(names, ["HDFC Main", "Razorpay"], "one each, and nothing is left for the third");
    const refused = race.find((result) => result.status === "rejected") as PromiseRejectedResult;
    assert.ok(reasonIs("ACCOUNT_LIMIT_REACHED")(refused.reason));
    assert.match(refused.reason.message, /Up to ₹5,000/);
  });

  await t.test("a daily limit starts again the next day in India", async () => {
    await useAccounts(["razorpay", 1_000]);
    const [one, two] = [await addStudent(), await addStudent()];
    const view = await start(one, 1_000);
    report(orderOf(view), "captured", 1_000);
    await sync(orderOf(view));
    await assert.rejects(start(two, 1), reasonIs("ACCOUNT_LIMIT_REACHED"));
    await inOrg(orgA, (tx) => tx.paymentAttempt.updateMany({ where: { studentId: one.id }, data: { countedOn: new Date(Date.now() - 2 * 86_400_000) } }));
    assert.equal((await start(two, 1_000)).attempts[0]!.status, "STARTED");
  });

  await t.test("after a failure the same account uses the same order, and failed accounts are not offered again", async () => {
    await useAccounts(["razorpay", 100_000], ["bankOne", 100_000], ["bankTwo", 100_000]);
    const student = await addStudent();
    const first = await start(student, 3_000);
    const orderId = orderOf(first);
    report(orderId, "failed", 3_000);
    assert.equal(await webhook("payment.failed", orderId), 200);
    let view = await state(student);
    assert.deepEqual([view.attempts[0]!.status, view.attempts[0]!.failReason, view.fee.pending], ["FAILED", "Bank declined", 0]);

    view = await retry(student, view.attempts[0]!.id, "SAME");
    assert.deepEqual([view.attempts.length, orderOf(view)], [2, orderId], "one order cannot be paid twice");
    assert.equal(await sync(orderId), "OPEN", "the first failure does not fail the second try");
    await assert.rejects(retry(student, view.attempts[1]!.id, "OTHER"), reasonIs("PAYMENT_CHANGED"));
    report(orderId, "failed", 3_000);
    await sync(orderId);
    const failed = await state(student);
    assert.equal(failed.attempts[0]!.status, "FAILED");
    // Two clicks on "other account" start one payment.
    const clicks = await Promise.allSettled([retry(student, failed.attempts[0]!.id, "OTHER"), retry(student, failed.attempts[0]!.id, "OTHER")]);
    assert.equal(clicks.filter(({ status }) => status === "fulfilled").length, 1);
    view = await state(student);
    assert.deepEqual([view.attempts[0]!.account, view.attempts[0]!.bank?.accountNumber, view.attempts[0]!.checkout], ["HDFC Main", "1234567890", null]);

    view = await attempts.reportFailure(student.actor, view.attempts[0]!.id, "App showed an error", gateway);
    assert.match(view.attempts[0]!.failReason!, /App showed an error/);
    assert.equal(view.attempts[0]!.bank, null, "bank details are shown only while waiting");
    view = await retry(student, view.attempts[0]!.id, "OTHER");
    assert.equal(view.attempts[0]!.account, "UPI Two");
    view = await attempts.reportFailure(student.actor, view.attempts[0]!.id, "", gateway);
    await assert.rejects(retry(student, view.attempts[0]!.id, "OTHER"), (error: unknown) => reasonIs("NO_OTHER_ACCOUNT")(error) && /do not pay again/.test((error as Error).message));
    assert.deepEqual((await records(student)).attempts.map(({ status }: any) => status), ["FAILED", "FAILED", "FAILED", "FAILED"]);
    // A new payment starts with every account again.
    assert.equal((await start(student, 3_000)).attempts[0]!.account, "Razorpay");
  });

  await t.test("a pending payment is not a failure and blocks a second one", async () => {
    await useAccounts(["razorpay", 100_000]);
    const student = await addStudent();
    const view = await start(student, 2_000), id = view.attempts[0]!.id, orderId = orderOf(view);
    const pending = report(orderId, "created", 2_000);
    assert.equal(await sync(orderId), "OPEN");
    assert.equal((await state(student)).attempts[0]!.status, "PROCESSING");
    await assert.rejects(attempts.reportFailure(student.actor, id, "", gateway), reasonIs("PAYMENT_PROCESSING"));
    await assert.rejects(start(student, 100), reasonIs("PAYMENT_IN_PROGRESS"));
    // Even long after the time for unpaid attempts.
    await sync(orderId, new Date(Date.now() + 5 * 3_600_000));
    assert.equal((await state(student)).attempts[0]!.status, "PROCESSING");
    report(orderId, "captured", 2_000, { id: pending.id });
    assert.equal(await sync(orderId), "PAID");
    assert.equal((await state(student)).fee.paid, 2_000);
  });

  await t.test("a payment first reported as failed can still succeed, and is counted once", async () => {
    await useAccounts(["razorpay", 100_000], ["bankOne", 100_000]);
    const student = await addStudent();
    const view = await start(student, 4_000), orderId = orderOf(view);
    const late = report(orderId, "failed", 4_000);
    await sync(orderId);
    await retry(student, view.attempts[0]!.id, "SAME");
    report(orderId, "captured", 4_000, { id: late.id });
    await Promise.all([webhook("payment.captured", orderId), webhook("order.paid", orderId)]);
    const saved = await records(student);
    assert.deepEqual(saved.attempts.map(({ status }: any) => status), ["PAID", "CLOSED"]);
    assert.equal(saved.payments.length, 1);

    // The student paid the whole fee elsewhere before the first payment came through. The money arrived, so it is recorded.
    const other = await addStudent();
    const first = await start(other, 20_000), firstOrder = orderOf(first);
    const lateToo = report(firstOrder, "failed", 20_000);
    await sync(firstOrder);
    const second = await retry(other, first.attempts[0]!.id, "OTHER");
    assert.equal((await submit(other, second.attempts[0]!.id, `UTR-LATE-${orgA.slice(0, 6)}`)).status, 201);
    report(firstOrder, "captured", 20_000, { id: lateToo.id });
    await Promise.all([sync(firstOrder), sync(firstOrder)]);
    assert.equal(await sync(firstOrder), "PAID");
    const after = await records(other);
    assert.equal(after.attempts[0].reviewReason, null);
    assert.deepEqual(after.payments.filter(({ status }: any) => status === "VERIFIED").map(({ amount }: any) => Number(amount)), [20_000]);
    assert.equal(after.notices.filter(({ type }) => type === "payment.online_needs_review").length, 0);

    // The same with a fee that was already verified: the second payment is above it, and the Admin is told once.
    const extraPayer = await addStudent();
    const begun = await start(extraPayer, 20_000), lateOrder = orderOf(begun);
    const slow = report(lateOrder, "failed", 20_000);
    await sync(lateOrder);
    await inOrg(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: extraPayer.id, stage: "REGISTRATION", amount: 20_000, proofFileKey: "x", attemptNo: 1, status: "VERIFIED", utr: `UTR-FIRST-${orgA}` } }));
    report(lateOrder, "captured", 20_000, { id: slow.id });
    assert.deepEqual([await sync(lateOrder), await sync(lateOrder)], ["PAID", "PAID"]);
    const extra = await records(extraPayer);
    assert.equal(extra.payments.length, 2);
    assert.equal(extra.notices.filter(({ type }) => type === "refund.decision_needed").length, 1);
  });

  await t.test("a wrong amount, currency or order is never counted", async () => {
    await useAccounts(["razorpay", 100_000]);
    for (const change of [{ amount: 100 }, { currency: "USD" }, { order_id: "order_other" }]) {
      const student = await addStudent();
      const view = await start(student, 500);
      report(orderOf(view), "captured", 500, change);
      assert.equal(await sync(orderOf(view)), "REVIEW", JSON.stringify(change));
      const saved = await records(student);
      assert.deepEqual([saved.payments.length, saved.attempts[0].reviewReason], [0, "AMOUNT_MISMATCH"]);
    }
  });

  await t.test("when Razorpay cannot be reached nothing is reserved and another account can be used", async () => {
    await useAccounts(["razorpay", 100_000], ["bankOne", 100_000]);
    const student = await addStudent();
    gateway.isDown = true;
    const view = await start(student, 700).finally(() => { gateway.isDown = false; });
    assert.deepEqual([view.attempts[0]!.status, view.fee.pending], ["FAILED", 0]);
    assert.equal((await retry(student, view.attempts[0]!.id, "OTHER")).attempts[0]!.account, "HDFC Main");
  });

  await t.test("a bank payment counts only after Accounts verifies it, and a rejection shows its reason", async () => {
    await useAccounts(["bankOne", 100_000]);
    const student = await addStudent({ withCollege: true });
    const utr = `UTR${orgA.slice(0, 8)}`;
    let view = await start(student, 8_000);
    const first = view.attempts[0]!.id;
    assert.equal((await send(student.userId, `/student/me/registration-payment/${first}/qr`)).status, 200);
    assert.equal((await send(student.userId, `/student/me/registration-payment/${first}/proof`, "POST", proof(""))).status, 400);
    assert.equal((await submit(await addStudent(), first, utr)).status, 404, "another student's payment");
    const sent = await submit(student, first, utr);
    assert.equal(sent.status, 201, JSON.stringify(sent.json));
    assert.deepEqual([sent.json.data.attempts[0].status, sent.json.data.fee.paid, sent.json.data.fee.pending], ["SUBMITTED", 0, 8_000]);
    assert.equal((await submit(student, first, `${utr}X`)).status, 409, "sent already");

    // The rest can be paid meanwhile, but not more than the rest.
    await assert.rejects(start(student, 12_001), reasonIs("ABOVE_REGISTRATION_FEE"));
    view = await start(student, 12_000);
    const second = view.attempts[0]!.id;
    assert.equal((await submit(student, second, ` ${utr.toLowerCase()} `)).json.error, "UTR_ALREADY_USED");
    assert.equal((await submit(student, second, `${utr}2`)).status, 201);

    const [one, two] = (await records(student)).payments;
    const decide = (id: string, body: unknown) => call("accounts", `/${id}/verify`, "PATCH", body);
    assert.equal((await decide(one.id, { decision: "VERIFIED", utr, amountPaid: 8_001, reason: "More" })).json.error, "ABOVE_REGISTRATION_FEE");
    assert.equal((await call("admin", `/${one.id}/verify`, "PATCH", { decision: "VERIFIED", utr, amountPaid: 8_000 })).status, 403);
    assert.equal((await decide(one.id, { decision: "REJECTED", reason: "Receipt is not readable" })).status, 200);
    view = await state(student);
    assert.match(view.attempts.find(({ id }) => id === first)!.failReason!, /Receipt is not readable/);
    assert.deepEqual([view.fee.paid, view.fee.pending, view.fee.remaining], [0, 12_000, 8_000]);
    const verified = await decide(two.id, { decision: "VERIFIED", utr: `${utr}2`, amountPaid: 12_000 });
    assert.deepEqual([verified.status, verified.json.data.registrationConfirmed], [200, false]);

    // The rejected reference may be sent again with a readable receipt.
    view = await start(student, 8_000);
    assert.equal((await submit(student, view.attempts[0]!.id, utr)).status, 201);
    const last = (await records(student)).payments.at(-1);
    const done = await decide(last.id, { decision: "VERIFIED", utr, amountPaid: 8_000 });
    assert.deepEqual([done.status, done.json.data.registrationConfirmed], [200, true]);
    const saved = await records(student);
    assert.ok(saved.completedAt);
    assert.equal(saved.assignedTo, users.officer.id);
  });

  await t.test("an older Remaining Fee receipt uses the student's limit but does not stop Accounts", async () => {
    await useAccounts(["bankOne", 100_000]);
    const student = await addStudent(), utr = `UTR-OLD-${orgA.slice(0, 6)}`;
    const view = await start(student, 8_000);
    assert.equal((await submit(student, view.attempts[0]!.id, utr)).status, 201);
    await inOrg(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: student.id, stage: "REMAINING", amount: 11_000, proofFileKey: "old", attemptNo: 1, status: "PENDING" } }));
    const { fee } = await state(student);
    assert.deepEqual([fee.paid, fee.pending, fee.remaining, fee.excess], [0, 19_000, 1_000, 0]);
    await assert.rejects(start(student, 1_001), reasonIs("ABOVE_REGISTRATION_FEE"));
    const receipt = (await records(student)).payments.find(({ stage }: any) => stage === "REGISTRATION");
    // Accounts decides the 8,000 as if the older receipt were not there.
    const verified = await call("accounts", `/${receipt.id}/verify`, "PATCH", { decision: "VERIFIED", utr, amountPaid: 8_000 });
    assert.equal(verified.status, 200, JSON.stringify(verified.json));
    assert.deepEqual([(await state(student)).fee.paid, (await state(student)).fee.pending], [8_000, 11_000]);
  });

  await t.test("unpaid attempts give their amount back, and a UTR can still be sent afterwards", async () => {
    await useAccounts(["bankOne", 5_000], ["razorpay", 5_000]);
    const [bank, online] = [await addStudent(), await addStudent()];
    const bankView = await start(bank, 5_000), onlineView = await start(online, 5_000);
    assert.deepEqual([bankView.attempts[0]!.account, onlineView.attempts[0]!.account], ["HDFC Main", "Razorpay"]);
    await sweepPaymentAttempts(orgA, new Date(Date.now() + 20 * 60_000), gateway);
    assert.deepEqual([(await state(bank)).attempts[0]!.status, (await state(online)).attempts[0]!.status], ["STARTED", "STARTED"]);
    await sweepPaymentAttempts(orgA, new Date(Date.now() + 61 * 60_000), gateway);
    assert.deepEqual([(await state(bank)).attempts[0]!.status, (await state(online)).attempts[0]!.status], ["CLOSED", "CLOSED"]);
    assert.equal((await state(online)).attempts[0]!.acceptsProof, false);
    const sent = await submit(bank, bankView.attempts[0]!.id, `UTR-CLOSED-${orgA.slice(0, 6)}`);
    assert.deepEqual([sent.status, sent.json.data.attempts[0].status], [201, "SUBMITTED"]);
    // The background check also finds money on an order whose webhook never came.
    report(onlineView.attempts[0]!.checkout!.orderId, "captured", 5_000);
    await sweepPaymentAttempts(orgA, new Date(), gateway);
    assert.equal((await state(online)).fee.paid, 5_000);
  });

  await t.test("students confirmed earlier keep their steps, and what they paid counts", async () => {
    await useAccounts(["razorpay", 100_000]);
    const student = await addStudent();
    await inOrg(orgA, async (tx) => {
      await tx.payment.create({ data: { organizationId: orgA, studentId: student.id, stage: "REGISTRATION", amount: 15_000, amountPaid: 15_000, proofFileKey: "old", attemptNo: 1, status: "VERIFIED" } });
      await tx.student.update({ where: { id: student.id }, data: { registrationCompletedAt: new Date("2026-12-01") } });
    });
    let view = await state(student);
    assert.deepEqual([view.isComplete, view.fee.remaining], [true, 5_000]);
    view = await start(student, 5_000);
    report(orderOf(view), "captured", 5_000);
    await sync(orderOf(view));
    const saved = await records(student);
    assert.equal(saved.completedAt!.toISOString(), "2026-12-01T00:00:00.000Z");
    assert.match(saved.notices.find(({ userId }) => userId === student.userId)!.payload.message, /fully paid/);
  });

  await t.test("Accounts can filter every attempt, and another organization sees none of them", async () => {
    const all = (await call("accounts", "/attempts?pageSize=100")).json.data;
    assert.ok(all.total > 20);
    assert.equal(all.attempts.some((row: any) => "accountNumber" in row.account), false);
    const failed = (await call("admin", `/attempts?status=FAILED&accountId=${accountIds.bankOne}`)).json.data;
    assert.ok(failed.attempts.length > 0);
    assert.ok(failed.attempts.every((row: any) => row.status === "FAILED" && row.account.id === accountIds.bankOne && row.failReason));
    const byUtr = (await call("accounts", `/attempts?search=utr-closed-${orgA.slice(0, 6)}`)).json.data;
    assert.deepEqual(byUtr.attempts.map(({ status, amount }: any) => [status, amount]), [["SUBMITTED", 5_000]]);
    assert.equal((await call("accounts", "/attempts?to=2026-01-01")).json.data.total, 0);
    assert.equal((await call("accounts", "/attempts?status=OTHER")).status, 400);
    const foreign = (await call("foreignAccounts", "/attempts")).json.data;
    assert.deepEqual([foreign.total, foreign.attempts], [0, []]);
    assert.equal(await inOrg(orgB, (tx) => tx.paymentAttempt.count()), 0);
    assert.equal((await inOrg<{ count: number }>(orgB, (tx) => tx.paymentAttempt.updateMany({ data: { status: "PAID" } }))).count, 0);
    await assert.rejects(inOrg(orgB, (tx) => tx.paymentReceivingAccount.create({ data: { organizationId: orgA, kind: "BANK", name: "Not mine" } })));
  });
});

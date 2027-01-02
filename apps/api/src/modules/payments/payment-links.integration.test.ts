import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import type { PaymentLinkGateway, RemotePaymentLink } from "./razorpay-client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { prisma }, { ApiError, errorHandler }, { studentStaffRouter }, { paymentsRouter }, links, { sweepPaymentLinks }, { createIntegrationWebhookRouter }, { notifyCounsellorOfStudentLogin }, { savePreferences, getStudentPortal }, { studentRouter }, { razorpayGateway, razorpayPayments, remotePaymentSchema }, { startPayment }, { STUDENT_WAIT_MS, withinTime }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("../../lib/errors.js"),
  import("../student/staff-routes.js"),
  import("./routes.js"),
  import("./link-service.js"),
  import("./link-worker.js"),
  import("../integrations/routes.js"),
  import("../notifications/service.js"),
  import("../student/service.js"),
  import("../student/routes.js"),
  import("./razorpay-client.js"),
  import("./attempt-service.js"),
  import("./online-details.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const orgA = randomUUID();
const orgB = randomUUID();
const user = (organizationId: string, role: string, permissions: string[] = []) => ({ id: randomUUID(), organizationId, role, permissions });
const write = ["students:read", "students:write"];
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN", ["payments:read"]),
  counsellor: user(orgA, "COUNSELLOR", write),
  otherCounsellor: user(orgA, "COUNSELLOR", write),
  readOnly: user(orgA, "COUNSELLOR", ["students:read"]),
  accounts: user(orgA, "ACCOUNTS", ["payments:verify"]),
  // Payment permissions given to these roles must not open online payment details.
  payingCounsellor: user(orgA, "COUNSELLOR", ["payments:read", "payments:verify"]),
  payingAdmission: user(orgA, "ADMISSION", ["payments:read"]),
  payingBatch: user(orgA, "BATCH", ["payments:read"]),
  foreignAccounts: user(orgB, "ACCOUNTS", ["payments:verify"]),
  admission: user(orgA, "ADMISSION", write),
  foreign: user(orgB, "COUNSELLOR", write),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN", ["payments:read"]),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
const actor = { organizationId: orgA, userId: users.counsellor.id };
let countryId = "";
let place = { branchId: "", stateId: "" };
let collegeId = "";
let openCollegeId = "";

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

/** Stands in for Razorpay. `remote` is what Razorpay would report for each link. */
const remote = new Map<string, RemotePaymentLink>();
const gateway: PaymentLinkGateway = {
  fetch: async (id) => remote.get(id)!,
  cancel: async (id) => {
    if (remote.get(id)!.status !== "created") throw new ApiError(400, "PAYMENT_LINK_REJECTED", "not cancellable");
    remote.set(id, { ...remote.get(id)!, status: "cancelled" });
    return remote.get(id)!;
  },
};
/** A link from before they were closed. */
const openLink = async (studentId: string, amount: number) => {
  const id = randomUUID();
  await inOrg(orgA, (tx) => tx.paymentLink.create({ data: { id, organizationId: orgA, studentId, stage: "REGISTRATION", amount, status: "ACTIVE", razorpayLinkId: `plink_${id}`, shortUrl: `https://rzp.io/i/${id}`, expiresAt: new Date(Date.now() + 86_400_000), createdById: users.counsellor.id } }));
  remote.set(`plink_${id}`, { id: `plink_${id}`, status: "created", amount: Math.round(amount * 100), amount_paid: 0, currency: "INR", short_url: `https://rzp.io/i/${id}`, payments: null });
  return { id };
};
const pay = (linkId: string, change: Partial<RemotePaymentLink> = {}) => {
  const link = remote.get(`plink_${linkId}`)!;
  remote.set(link.id, { ...link, status: "paid", amount_paid: link.amount, payments: [{ payment_id: `pay_${linkId}`, amount: link.amount, status: "captured" }], ...change });
};
const sync = (linkId: string) => links.syncPaymentLink(orgA, linkId, { gateway });
const reasonIs = (reason: string) => (error: unknown) => error instanceof ApiError && error.reason === reason;

const webhookSecret = "integration-secret";
const app = express();
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
  next();
});
app.use("/api/webhooks", createIntegrationWebhookRouter({ razorpayWebhookSecret: webhookSecret, razorpay: { findLink: (id) => links.findLinkByRazorpayId(id, async () => [orgB, orgA]), syncLink: (organizationId, linkId) => links.syncPaymentLink(organizationId, linkId, { gateway }), logCode: () => undefined } }));
app.use(express.json());
app.use(cookieParser());
app.use("/api/student", studentRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/payments", paymentsRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const baseUrl = `http://127.0.0.1:${address.port}/api`;
const request = (who: Who, path: string, method = "GET", body?: unknown) => fetch(`${baseUrl}${path}`, {
  method,
  headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, "Content-Type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
const webhook = (linkId: string) => {
  const body = JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: `plink_${linkId}` } } } });
  return fetch(`${baseUrl}/webhooks/razorpay`, { method: "POST", headers: { "X-Razorpay-Signature": createHmac("sha256", webhookSecret).update(body).digest("hex") }, body });
};

const studentCookie = async (userId: string) => {
  const familyId = randomUUID();
  await inOrg(orgA, (tx) => tx.refreshToken.create({ data: { id: randomUUID(), userId, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } }));
  return `crm_access=${encodeURIComponent(accessToken({ userId, organizationId: orgA, role: "STUDENT" as never, sessionId: familyId }))}`;
};

let studentCount = 0;
const addStudent = (options: { collegeId?: string; counsellorId?: string } = {}) => inOrg(orgA, async (tx) => {
  const id = randomUUID(), userId = randomUUID(), leadId = randomUUID();
  const phone = `91${String(studentCount += 1).padStart(8, "0")}`;
  const counsellorId = options.counsellorId ?? users.counsellor.id;
  await tx.user.create({ data: { id: userId, organizationId: orgA, email: `${userId}@test.invalid`, name: "Student", role: "STUDENT", status: "ACTIVE", mustChangePassword: false } });
  await tx.lead.create({ data: { id: leadId, organizationId: orgA, ownerId: counsellorId, assignedToId: counsellorId, name: "Student", phone, ...place } });
  await tx.student.create({ data: { id, organizationId: orgA, userId, leadId, ...place, fullName: `Student ${phone}`, phone, registrationNo: id, registrationId: id } });
  if (options.collegeId) await tx.collegeApplication.create({ data: { organizationId: orgA, studentId: id, collegeId: options.collegeId, preference: 1 } });
  return { id, userId, fullName: `Student ${phone}` };
});
const recordsFor = (studentId: string) => inOrg(orgA, async (tx) => ({
  payments: await tx.payment.findMany({ where: { studentId }, orderBy: { attemptNo: "asc" } }),
  links: await tx.paymentLink.findMany({ where: { studentId }, orderBy: { createdAt: "asc" } }),
  applications: await tx.collegeApplication.findMany({ where: { studentId } }),
  updates: await tx.studentUpdate.count({ where: { studentId } }),
  audits: (await tx.auditLog.findMany({ where: { metadata: { path: ["studentId"], equals: studentId } } })).map(({ action }: { action: string }) => action).sort(),
  notices: (await tx.notification.findMany({ where: { payload: { path: ["studentId"], equals: studentId } } })).map(({ userId, type }: { userId: string; type: string }) => ({ userId, type })),
}));

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["notification", "auditLog", "studentUpdate", "collegeApplicationAssignmentHistory", "collegeApplication", "paymentLink", "paymentProof", "payment", "student", "lead", "employeeCollegeAccess", "college", "lookupValue", "branch", "userPermission", "refreshToken", "user"])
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

test("online registration payments", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `links-${organizationId}`, workspaceType: "SAAS" } });
      const members = Object.entries(users).filter(([, member]) => member.organizationId === organizationId);
      for (const [name, member] of members) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      const admin = members.find(([, member]) => member.role === "CRM_ORGANIZATION_ADMIN")![1];
      await tx.userPermission.createMany({ data: members.flatMap(([, member]) => member.permissions.map((permissionId) => ({ organizationId, userId: member.id, permissionId, effect: "ALLOW", grantedBy: admin.id }))) });
      for (const code of ["VERIFIED", "REJECTED"]) await tx.lookupValue.create({ data: { organizationId, category: "payment.verification_decision", code, label: code } });
    });
  await inOrg(orgA, async (tx) => {
    const country = await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } });
    countryId = country.id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZX" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `L-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    place = { branchId, stateId: state.id };
    collegeId = (await tx.college.create({ data: { organizationId: orgA, name: "Staffed", city: "Test", country: "Test" } })).id;
    openCollegeId = (await tx.college.create({ data: { organizationId: orgA, name: "Unstaffed", city: "Test", country: "Test" } })).id;
    await tx.employeeCollegeAccess.create({ data: { organizationId: orgA, collegeId, employeeId: users.admission.id } });
  });

  await t.test("only the assigned counsellor with students:write can check or cancel an existing link", async () => {
    const student = await addStudent();
    const link = await openLink(student.id, 500);
    const denied: Array<[Who, number]> = [["admin", 403], ["accounts", 403], ["admission", 403], ["readOnly", 403], ["otherCounsellor", 404], ["foreign", 404], ["foreignAdmin", 403]];
    for (const [who, status] of denied)
      for (const [path, body] of [[`/${link.id}/cancel`, {}], [`/${link.id}/check`, {}]] as const)
        assert.equal((await request(who, `/organization/students/${student.id}/payment-links${path}`, "POST", body)).status, status, `${who} ${path}`);
    const records = await recordsFor(student.id);
    assert.deepEqual(records.links.map(({ status }: { status: string }) => status), ["ACTIVE"]);
    // A link of one student cannot be reached through another student.
    const sibling = await addStudent();
    await assert.rejects(links.cancelPaymentLink(actor, sibling.id, link.id, gateway), reasonIs("NOT_FOUND"));
    const detail = await (await request("counsellor", `/organization/students/${student.id}`)).json() as { data: Record<string, any> };
    assert.equal(detail.data.paymentLink.amount, 500);
    assert.equal(detail.data.registrationPaid, false);
    assert.equal("razorpayLinkId" in detail.data.paymentLink, false);
    assert.equal("payments" in detail.data, false);
  });

  await t.test("nobody can create a payment link any more", async () => {
    const student = await addStudent();
    for (const who of ["counsellor", "otherCounsellor", "foreign"] as const) {
      const response = await request(who, `/organization/students/${student.id}/payment-links`, "POST", { amount: 100 });
      assert.equal(response.status, 410, who);
      assert.equal(((await response.json()) as { error: string }).error, "PAYMENT_LINKS_CLOSED");
    }
    assert.equal((await recordsFor(student.id)).links.length, 0);
    assert.equal("createPaymentLink" in links, false);
    assert.equal("create" in razorpayGateway, false);
  });

  await t.test("any amount from ₹1 of an existing link is recorded exactly, whatever fee is on the student", async () => {
    for (const [amount, paise] of [[1, 100], [1234.56, 123456], [4.35, 435], [250000, 25000000]] as const) {
      const student = await addStudent();
      await inOrg(orgA, (tx) => tx.student.update({ where: { id: student.id }, data: { registrationFee: 9999, remainingFee: 1 } }));
      const link = await openLink(student.id, amount);
      assert.equal(remote.get(`plink_${link.id}`)?.amount, paise);
      pay(link.id);
      assert.equal((await sync(link.id)).status, "PAID");
      const { payments: [payment] } = await recordsFor(student.id);
      assert.equal(Number(payment.amount), amount);
      assert.equal(Number(payment.amountPaid), amount);
    }
  });

  await t.test("the database refuses a second active link for a student", async () => {
    const student = await addStudent();
    await openLink(student.id, 100);
    await assert.rejects(openLink(student.id, 5));
  });

  await t.test("a paid link completes registration once, however often it is reported", async () => {
    const student = await addStudent({ collegeId });
    const link = await openLink(student.id, 20000);
    assert.equal((await sync(link.id)).status, "ACTIVE", "not paid yet");
    pay(link.id);
    const responses = await Promise.all([webhook(link.id), webhook(link.id), webhook(link.id), sync(link.id), links.checkPaymentLink(actor, student.id, link.id, gateway)]);
    for (const response of responses.slice(0, 3)) assert.equal((response as Response).status, 200);
    assert.equal((await webhook(link.id)).status, 200);
    const records = await recordsFor(student.id);
    assert.equal(records.payments.length, 1);
    assert.equal(records.payments[0].status, "VERIFIED");
    assert.equal(records.payments[0].utr, `pay_${link.id}`);
    assert.equal(records.links[0].paymentId, records.payments[0].id);
    assert.equal(records.applications.length, 1);
    assert.equal(records.applications[0].assignedToId, users.admission.id);
    assert.equal(records.updates, 1);
    assert.equal(records.audits.filter((action: string) => action === "payment_link.paid").length, 1);
    for (const [userId, type] of [[users.counsellor.id, "payment.registration_verified"], [users.accounts.id, "payment.online_received"], [users.admission.id, "admission.application_assigned"]])
      assert.equal(records.notices.filter((notice: { userId: string; type: string }) => notice.userId === userId && notice.type === type).length, 1, type);
    const list = await (await request("accounts", "/organization/payments")).json() as { data: { payments: Array<Record<string, unknown>> } };
    const listed = list.data.payments.find(({ studentId }) => studentId === student.id);
    assert.equal(listed?.paidOnline, true);
    assert.equal("paymentLink" in listed!, false);
  });

  await t.test("a returning student checks only their own latest link, whatever the address says", async (st) => {
    st.mock.method(razorpayGateway, "fetch", gateway.fetch);
    const [student, other, withoutLink] = [await addStudent(), await addStudent(), await addStudent()];
    const link = await openLink(student.id, 100);
    const otherLink = await openLink(other.id, 200);
    const check = async (userId: string, query = "", body: unknown = {}) => {
      const response = await fetch(`${baseUrl}/student/me/payment-link/check${query}`, { method: "POST", headers: { Cookie: await studentCookie(userId), "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return { status: response.status, data: ((await response.json()) as { data?: Record<string, unknown> }).data };
    };
    pay(otherLink.id);
    const forged = await check(student.userId, `?payment=return&razorpay_payment_link_status=paid&razorpay_payment_id=pay_fake&razorpay_payment_link_id=plink_${otherLink.id}`, { linkId: otherLink.id, studentId: other.id, status: "PAID" });
    assert.equal(forged.status, 200);
    assert.deepEqual([forged.data?.id, forged.data?.status], [link.id, "ACTIVE"]);
    assert.equal("razorpayLinkId" in forged.data!, false);
    assert.equal((await recordsFor(student.id)).payments.length, 0);
    assert.equal((await recordsFor(other.id)).links[0].status, "ACTIVE", "the other student's link was not checked");
    assert.equal((await check(withoutLink.userId)).status, 404);
    assert.equal((await fetch(`${baseUrl}/student/me/payment-link/check`, { method: "POST" })).status, 401);
    await assert.rejects(links.checkOwnPaymentLink(orgB, student.userId, gateway), reasonIs("NOT_FOUND"));
    for (const who of ["counsellor", "accounts", "admin"] as const)
      assert.equal((await request(who, "/student/me/payment-link/check", "POST")).status, 404, who);

    // The student's checks, the webhook and the counsellor's check arrive together.
    pay(link.id);
    const [first, second, ...rest] = await Promise.all([check(student.userId), check(student.userId), webhook(link.id), webhook(link.id), links.checkPaymentLink(actor, student.id, link.id, gateway), sync(link.id)]);
    assert.deepEqual([first.data?.status, second.data?.status], ["PAID", "PAID"]);
    assert.equal(rest.length, 4);
    const records = await recordsFor(student.id);
    assert.equal(records.payments.length, 1);
    assert.equal(records.audits.filter((action: string) => action === "payment_link.paid").length, 1);
    assert.equal(records.notices.filter(({ type }: { type: string }) => type === "payment.online_received").length, 1);

    // Once settled, Razorpay is not asked again.
    st.mock.method(razorpayGateway, "fetch", async () => { throw new Error("must not be called"); });
    assert.equal((await check(student.userId)).data?.status, "PAID");
    // One check was already made above. The limit is 12 a minute for each student.
    for (let index = 0; index < 11; index += 1) assert.equal((await check(withoutLink.userId)).status, 404);
    assert.equal((await check(withoutLink.userId)).status, 429);
    assert.equal((await check(student.userId)).status, 200);
  });

  await t.test("online payment details are only for Accounts and the admin, and work without Razorpay or a UTR", async (st) => {
    const student = await addStudent();
    const link = await openLink(student.id, 750.5);
    pay(link.id);
    await sync(link.id);
    const { payments: [payment] } = await recordsFor(student.id);
    const path = `/organization/payments/${payment.id}/online-details`;
    const paidAt = new Date("2026-12-27T06:30:00.000Z");
    let reply: () => unknown = () => ({ id: `pay_${link.id}`, method: "upi", created_at: paidAt.getTime() / 1000, email: "payer@test.invalid", contact: "+919999999999", vpa: "payer@bank", acquirer_data: { rrn: "412345678901" } });
    const fetchPayment = st.mock.method(razorpayPayments, "fetch", async () => remotePaymentSchema.parse(reply()));
    const details = async (who: Who) => {
      const response = await request(who, path);
      assert.equal(response.status, 200, who);
      return ((await response.json()) as { data: Record<string, unknown> }).data;
    };
    for (const who of ["accounts", "admin"] as const)
      assert.deepEqual(await details(who), {
        studentName: student.fullName, registrationId: student.id,
        amount: 750.5, status: "VERIFIED", paidAt: paidAt.toISOString(), method: "upi", razorpayPaymentId: `pay_${link.id}`, razorpayLinkId: `plink_${link.id}`, razorpayOrderId: null,
        bankReference: "412345678901", createdBy: "counsellor", razorpayReachable: true,
      });

    // A missing UTR or method is empty, not an error.
    for (const acquirer_data of [undefined, null, [], {}, { rrn: null, auth_code: "123" }, { rrn: "" }]) {
      reply = () => ({ created_at: paidAt.getTime() / 1000, acquirer_data });
      const data = await details("accounts");
      assert.deepEqual([data.bankReference, data.method, data.razorpayReachable], [null, null, true]);
    }
    reply = () => ({ method: "netbanking", acquirer_data: { bank_transaction_id: "BANK-1" } });
    assert.equal((await details("accounts")).bankReference, "BANK-1");
    reply = () => { throw new ApiError(502, "PAYMENT_SERVICE_UNAVAILABLE", "down"); };
    const saved = await details("accounts");
    assert.deepEqual([saved.razorpayReachable, saved.bankReference, saved.amount, saved.razorpayPaymentId], [false, null, 750.5, `pay_${link.id}`]);
    assert.ok(saved.paidAt);

    const calls = fetchPayment.mock.callCount();
    for (const who of ["counsellor", "payingCounsellor", "admission", "payingAdmission", "payingBatch"] as const)
      assert.equal((await request(who, path)).status, 403, who);
    assert.equal((await fetch(`${baseUrl}${path}`, { headers: { Cookie: await studentCookie(student.userId) } })).status, 403, "student");
    for (const who of ["foreignAccounts", "foreignAdmin"] as const) assert.equal((await request(who, path)).status, 404, who);
    const proofPayment = await inOrg<{ id: string }>(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: student.id, stage: "REMAINING", amount: 5, proofFileKey: "proof", attemptNo: 1, status: "PENDING" } }));
    assert.equal((await request("accounts", `/organization/payments/${proofPayment.id}/online-details`)).status, 404);
    assert.equal(fetchPayment.mock.callCount(), calls, "Razorpay is not asked for a refused request");
  });

  await t.test("a student reads the online details of their own payment, and only the needed fields", async (st) => {
    const student = await addStudent(), other = await addStudent();
    const link = await openLink(student.id, 900);
    pay(link.id);
    await sync(link.id);
    const { payments: [payment] } = await recordsFor(student.id);
    const read = async (userId: string, paymentId: string) => {
      const response = await fetch(`${baseUrl}/student/me/payments/${paymentId}/online-details`, { headers: { Cookie: await studentCookie(userId) } });
      return { status: response.status, text: await response.text() };
    };
    const paidAt = new Date("2026-12-27T06:30:00.000Z");
    const fetchPayment = st.mock.method(razorpayPayments, "fetch", async () => remotePaymentSchema.parse({ method: "upi", created_at: paidAt.getTime() / 1000, email: "payer@test.invalid", contact: "+919999999999", vpa: "payer@bank", card: { last4: "1111" }, acquirer_data: { rrn: "412345678901" } }));
    const own = await read(student.userId, payment.id);
    assert.equal(own.status, 200, own.text);
    assert.deepEqual(JSON.parse(own.text).data, { paidAt: paidAt.toISOString(), method: "upi", bankReference: "412345678901", razorpayPaymentId: `pay_${link.id}`, razorpayReachable: true });
    assert.equal(/payer|9999999999|1111|counsellor/.test(own.text), false);
    assert.equal(fetchPayment.mock.callCount(), 1);

    // Ownership is checked first, so Razorpay hears nothing about a refused request.
    const receipt = await inOrg<{ id: string }>(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: student.id, stage: "REGISTRATION", amount: 5, proofFileKey: "proof", attemptNo: 50, status: "PENDING" } }));
    for (const [userId, paymentId] of [[other.userId, payment.id], [student.userId, receipt.id], [student.userId, randomUUID()]] as const)
      assert.equal((await read(userId, paymentId)).status, 404);
    for (const who of ["admin", "accounts", "counsellor", "foreignAdmin"] as const)
      assert.equal((await request(who, `/student/me/payments/${payment.id}/online-details`)).status, 403, who);
    assert.equal(fetchPayment.mock.callCount(), 1);

    const saved = { paidAt: payment.verifiedAt.toISOString(), method: null, bankReference: null, razorpayPaymentId: `pay_${link.id}`, razorpayReachable: false };
    fetchPayment.mock.mockImplementation(async () => { throw new ApiError(502, "PAYMENT_SERVICE_UNAVAILABLE", "down"); });
    assert.deepEqual(JSON.parse((await read(student.userId, payment.id)).text).data, saved);

    // Razorpay never answers: the saved details come after 5 seconds.
    fetchPayment.mock.mockImplementation(() => new Promise<never>(() => undefined));
    const started = Date.now();
    const late = await read(student.userId, payment.id);
    const waited = Date.now() - started;
    assert.deepEqual([late.status, JSON.parse(late.text).data], [200, saved]);
    assert.equal(STUDENT_WAIT_MS, 5_000);
    assert.ok(waited >= 4_900 && waited < 7_500, `waited ${waited} ms`);
  });

  await t.test("the time limit covers all requests together, not each one", async () => {
    const step = () => new Promise<void>((resolve) => { setTimeout(resolve, 150); });
    assert.equal(await withinTime(220, (async () => { await step(); await step(); return "done"; })()), null);
    assert.equal(await withinTime(2_000, (async () => { await step(); await step(); return "done"; })()), "done");
  });

  await t.test("the reads that screens repeat every 15 seconds never ask Razorpay", async (st) => {
    const student = await addStudent();
    const link = await openLink(student.id, 100);
    const refuse = async (): Promise<never> => { throw new Error("Razorpay must not be asked"); };
    const mocks = [...(["fetch", "cancel"] as const).map((name) => st.mock.method(razorpayGateway, name, refuse)), st.mock.method(razorpayPayments, "fetch", refuse)];
    const portal = await fetch(`${baseUrl}/student/me`, { headers: { Cookie: await studentCookie(student.userId) } });
    assert.equal(((await portal.json()) as { data: { paymentLink: { id: string } } }).data.paymentLink.id, link.id);
    for (const [who, path] of [["counsellor", "/organization/students"], ["counsellor", `/organization/students/${student.id}`], ["accounts", "/organization/payments"], ["accounts", "/organization/payments/counts"]] as const)
      assert.equal((await request(who, path)).status, 200, path);
    assert.deepEqual(mocks.map(({ mock }) => mock.callCount()), [0, 0, 0]);
  });

  await t.test("a wrong amount, currency, link or partial payment confirms nothing and alerts Accounts once", async () => {
    for (const change of [{ amount_paid: 100 }, { amount: 100, amount_paid: 100 }, { currency: "USD" }, { id: "plink_other" }, { status: "partially_paid", amount_paid: 100 }] as Array<Partial<RemotePaymentLink>>) {
      const student = await addStudent({ collegeId });
      const link = await openLink(student.id, 5000);
      const reported = { ...remote.get(`plink_${link.id}`)!, status: "paid" as const, amount_paid: 500000, payments: [{ payment_id: `pay_${link.id}`, amount: 500000, status: "captured" }], ...change };
      remote.set(`plink_${link.id}`, reported);
      for (let attempt = 0; attempt < 2; attempt += 1) assert.equal((await sync(link.id)).status, "REVIEW", JSON.stringify(change));
      const records = await recordsFor(student.id);
      assert.equal(records.payments.length, 0);
      assert.equal(records.applications[0].assignedToId, null);
      assert.deepEqual(records.notices, [{ userId: users.accounts.id, type: "payment.online_needs_review" }]);
    }
  });

  await t.test("a paid link without a captured payment stays active until Razorpay reports one", async () => {
    const student = await addStudent();
    const link = await openLink(student.id, 700);
    pay(link.id, { payments: null });
    assert.equal((await sync(link.id)).status, "ACTIVE");
    pay(link.id);
    assert.equal((await sync(link.id)).status, "PAID");
  });

  await t.test("cancelling closes the link, but a payment that arrived first is kept", async () => {
    const student = await addStudent();
    const first = await openLink(student.id, 300);
    assert.equal((await links.cancelPaymentLink(actor, student.id, first.id, gateway)).status, "CANCELLED");
    await assert.rejects(links.cancelPaymentLink(actor, student.id, first.id, gateway), reasonIs("PAYMENT_LINK_CLOSED"));
    const second = await openLink(student.id, 400);
    pay(second.id);
    assert.equal((await links.cancelPaymentLink(actor, student.id, second.id, gateway)).status, "PAID");
    // Money on the cancelled link is flagged for a refund, not counted as a second payment.
    pay(first.id);
    assert.equal((await webhook(first.id)).status, 200);
    const records = await recordsFor(student.id);
    assert.equal(records.payments.length, 1);
    assert.equal(records.links[0].status, "REVIEW");
    assert.equal(records.links[0].reviewReason, "LINK_CLOSED");
  });

  await t.test("money on an open link is recorded once, also when the fee was verified meanwhile", async () => {
    const student = await addStudent();
    const link = await openLink(student.id, 6254);
    await inOrg(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId: student.id, stage: "REGISTRATION", amount: 20_000, proofFileKey: "x", attemptNo: 1, status: "VERIFIED", utr: `FULL-${student.id}` } }));
    pay(link.id);
    assert.deepEqual([(await sync(link.id)).status, (await sync(link.id)).status], ["PAID", "PAID"]);
    const { payments, notices } = await recordsFor(student.id);
    assert.deepEqual(payments.map(({ amount }: any) => Number(amount)).sort((a: number, b: number) => a - b), [6_254, 20_000], "the extra amount then waits in Refunds");
    assert.equal(notices.filter(({ type }: any) => type === "payment.online_needs_review").length, 0);
  });

  await t.test("an open link must be settled before the student can pay in the portal", async () => {
    const student = await addStudent();
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: student.id }, data: { declarationAcceptedAt: new Date() } }));
    const link = await openLink(student.id, 100);
    await assert.rejects(startPayment({ organizationId: orgA, userId: student.userId }, 100), reasonIs("PAYMENT_LINK_ACTIVE"));
    assert.equal((await request("counsellor", `/organization/students/${student.id}/cancel-registration`, "POST", { reason: "Test" })).status, 409);
    const portal = await getStudentPortal(orgA, student.userId) as { paymentLink?: { shortUrl: string | null } | null };
    assert.equal(portal.paymentLink?.shortUrl, `https://rzp.io/i/${link.id}`);
    await links.cancelPaymentLink(actor, student.id, link.id, gateway);
    await assert.rejects(startPayment({ organizationId: orgA, userId: student.userId }, 100), reasonIs("PAYMENTS_UNAVAILABLE"));
  });

  await t.test("the background check confirms missed payments, expires links and releases unfinished ones", async () => {
    const [paid, expired, stuck] = [await addStudent(), await addStudent(), await addStudent()];
    const paidLink = await openLink(paid.id, 100);
    const expiredLink = await openLink(expired.id, 100);
    pay(paidLink.id);
    remote.set(`plink_${expiredLink.id}`, { ...remote.get(`plink_${expiredLink.id}`)!, status: "expired" });
    await inOrg(orgA, (tx) => tx.paymentLink.create({ data: { organizationId: orgA, studentId: stuck.id, stage: "REGISTRATION", amount: 5, status: "CREATING", expiresAt: new Date(), createdById: users.counsellor.id, createdAt: new Date(Date.now() - 11 * 60_000) } }));
    await sweepPaymentLinks(orgA, new Date(), gateway);
    assert.equal((await recordsFor(paid.id)).payments.length, 1);
    assert.equal((await recordsFor(expired.id)).links[0].status, "EXPIRED");
    assert.equal((await recordsFor(stuck.id)).links[0].status, "FAILED");
  });

  await t.test("a student who paid first reaches Admission when they choose a college", async () => {
    const student = await addStudent();
    const link = await openLink(student.id, 20000);
    pay(link.id);
    await sync(link.id);
    assert.equal((await recordsFor(student.id)).applications.length, 0);
    await savePreferences(orgA, student.userId, [collegeId, openCollegeId]);
    const records = await recordsFor(student.id);
    const assignee = (id: string) => records.applications.find((item: { collegeId: string }) => item.collegeId === id).assignedToId;
    assert.equal(assignee(collegeId), users.admission.id);
    assert.equal(assignee(openCollegeId), null);
    const unassigned = () => recordsFor(student.id).then(({ notices }) => notices.filter(({ type }: { type: string }) => type === "admission.application_unassigned"));
    assert.deepEqual(await unassigned(), [{ userId: users.admin.id, type: "admission.application_unassigned" }]);
    // Saving the same choice again does not repeat the alert.
    await savePreferences(orgA, student.userId, [collegeId, openCollegeId]);
    assert.equal((await unassigned()).length, 1);
  });

  await t.test("the assigned counsellor gets one login alert per student every 30 minutes", async () => {
    const [student, other] = [await addStudent(), await addStudent({ counsellorId: users.otherCounsellor.id })];
    for (let login = 0; login < 3; login += 1) await notifyCounsellorOfStudentLogin(orgA, student.userId);
    await notifyCounsellorOfStudentLogin(orgA, other.userId);
    assert.deepEqual((await recordsFor(student.id)).notices, [{ userId: users.counsellor.id, type: "student.logged_in" }]);
    assert.deepEqual((await recordsFor(other.id)).notices, [{ userId: users.otherCounsellor.id, type: "student.logged_in" }]);
    await inOrg(orgA, (tx) => tx.notification.updateMany({ where: { userId: users.counsellor.id, type: "student.logged_in" }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } }));
    await notifyCounsellorOfStudentLogin(orgA, student.userId);
    assert.equal((await recordsFor(student.id)).notices.length, 2);
    // Staff and unknown users trigger nothing and never throw.
    await notifyCounsellorOfStudentLogin(orgA, users.accounts.id);
    await notifyCounsellorOfStudentLogin(orgB, student.userId);
  });

  await t.test("another organization cannot read or change these links", async () => {
    const student = await addStudent();
    const link = await openLink(student.id, 100);
    assert.equal(await inOrg(orgB, (tx) => tx.paymentLink.count()), 0);
    assert.equal((await inOrg<{ count: number }>(orgB, (tx) => tx.paymentLink.updateMany({ where: { id: link.id }, data: { status: "PAID" } }))).count, 0);
    await assert.rejects(links.syncPaymentLink(orgB, link.id, { gateway }), reasonIs("NOT_FOUND"));
    await assert.rejects(inOrg(orgB, (tx) => tx.paymentLink.create({ data: { organizationId: orgA, studentId: student.id, stage: "REMAINING", amount: 5, expiresAt: new Date(), createdById: users.counsellor.id } })));
  });
});

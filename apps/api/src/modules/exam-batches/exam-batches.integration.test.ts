import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, mock } from "node:test";
import nodemailer from "nodemailer";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const mails: Array<{ to: string; subject: string; text: string }> = [];
let mailFails = false;
// No test may send a real email.
mock.method(nodemailer, "createTransport", () => ({
  sendMail: async (mail: (typeof mails)[number]) => {
    if (mailFails) throw new Error("mail server down");
    mails.push(mail);
  },
}));
const [{ accessToken }, { examBatchRouter }, { errorHandler }, { prisma }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("./routes.js"),
  import("../../lib/errors.js"),
  import("../../lib/prisma.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const orgA = randomUUID(), orgB = randomUUID();
const user = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  officer: user(orgA, "ADMISSION"),
  counsellor: user(orgA, "COUNSELLOR"),
  student: user(orgA, "STUDENT"),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
const samara = randomUUID(), kazan = randomUUID(), translatorA = randomUUID();
const one = randomUUID(), two = randomUUID(), unpaid = randomUUID();
const appOne = randomUUID(), appOneSecond = randomUUID(), appTwo = randomUUID(), appUnpaid = randomUUID();
let countryId = "";

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

const app = express();
// The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL by default.
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", { get: () => req.headers["x-test-workspace"] ?? "INTERNAL", set: () => undefined });
  next();
});
app.use(express.json());
app.use(cookieParser());
app.use("/api/organization/exam-batches", examBatchRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const request = (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${address.port}/api/organization/exam-batches${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
const call = async (...args: Parameters<typeof request>) => {
  const response = await request(...args);
  return { status: response.status, json: await response.json().catch(() => null) as any };
};
const names = (result: { json: any }) => result.json.data.map(({ fullName }: any) => fullName).sort();

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["auditLog", "notification", "examBatchStudent", "examBatch", "collegeApplicationHistory", "documentTranslation", "payment", "collegeApplication", "student", "branch", "college", "lookupValue", "roleGrant", "refreshToken", "user"])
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

test("the Exam Batch module", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `exams-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      // Staff hold the permission here, to prove that only the Organization Admin gets in.
      await tx.roleGrant.createMany({ data: ["CRM_ORGANIZATION_ADMIN", "ADMISSION", "COUNSELLOR"].map((role) => ({ id: randomUUID(), organizationId, role, permission: "applications:manage", scope: "ALL" })) });
    });
  await inOrg(orgA, async (tx) => {
    countryId = (await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } })).id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZX" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `B-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    await tx.lookupValue.create({ data: { id: translatorA, organizationId: orgA, category: "translator", code: "AMINE", label: "AMINE" } });
    await tx.college.createMany({ data: [
      { id: samara, organizationId: orgA, name: "Samara University", city: "Samara", country: "Russia", collegeType: "SELF" },
      { id: kazan, organizationId: orgA, name: "Kazan University", city: "Kazan", country: "Kazakhstan" },
    ] });
    for (const [id, fullName, status] of [[one, "Asha One", "VERIFIED"], [two, "Ravi Two", "VERIFIED"], [unpaid, "Not Paid", "PENDING"]] as const) {
      await tx.student.create({ data: { id, organizationId: orgA, branchId, stateId: state.id, fullName, phone: "9000000000", email: id === one ? "asha@test.invalid" : null, userId: id === one ? users.student.id : null, dob: new Date("2005-01-01"), registrationNo: id, registrationId: id, registrationCompletedAt: status === "VERIFIED" ? new Date() : null } });
      await tx.payment.create({ data: { id: randomUUID(), organizationId: orgA, studentId: id, stage: "REGISTRATION", amount: 100, proofFileKey: "test.pdf", attemptNo: 1, status } });
    }
    for (const [id, studentId, collegeId, preference] of [[appOneSecond, one, kazan, 2], [appOne, one, samara, 1], [appTwo, two, kazan, 1], [appUnpaid, unpaid, samara, 1]] as const)
      await tx.collegeApplication.create({ data: { id, organizationId: orgA, studentId, collegeId, preference, slug: `exam-${id}` } });
    await tx.lookupValue.createMany({ data: ["PENDING", "SCHEDULED", "PASSED", "FAILED"].map((code) => ({ organizationId: orgA, category: "college_application.exam_status", code, label: code })) });
    // Asha and Ravi have their translation back. The third student is still with the translator.
    for (const [applicationId, status] of [[appOne, "RECEIVED"], [appTwo, "RECEIVED"], [appUnpaid, "APPLIED"]] as const)
      await tx.documentTranslation.create({ data: { organizationId: orgA, applicationId, translatorId: translatorA, appliedById: users.admin.id, status, receivedAt: status === "RECEIVED" ? new Date() : null } });
  });
  const summary = async () => (await call("admin", "GET", "/summary")).json.data;
  const detail = async (id: string) => (await call("admin", "GET", `/${id}`)).json.data;
  const application = (id: string) => inOrg<any>(orgA, (tx) => tx.collegeApplication.findUnique({ where: { id }, include: { examStatus: true, examType: true } }));
  const later = new Date(Date.now() + 86_400_000 * 3).toISOString();
  const input = { name: "Written 1", type: "WRITTEN", examAt: later, meetingUrl: "https://meet.example.com/abc", applicationIds: [appOne] };
  let written = "", interview = "";

  await t.test("only students whose translation is received wait for an exam", async () => {
    assert.deepEqual(names(await call("admin", "GET", "/students")), ["Asha One", "Ravi Two"]);
    assert.deepEqual(names(await call("admin", "GET", "/eligible?type=WRITTEN")), ["Asha One", "Ravi Two"]);
    assert.deepEqual(await summary(), { pending: 2, scheduled: 0, passed: 0, failed: 0 });
  });

  await t.test("wrong details and students who cannot join are refused, and nothing is saved", async () => {
    for (const meetingUrl of ["http://meet.example.com", "javascript:alert(1)", "meet"]) assert.equal((await call("admin", "POST", "", { ...input, meetingUrl })).status, 400, meetingUrl);
    assert.equal((await call("admin", "POST", "", { ...input, organizationId: orgB })).status, 400);
    assert.equal((await call("admin", "POST", "", { ...input, applicationIds: [appOne, appUnpaid] })).status, 409);
    assert.deepEqual((await call("admin", "GET", "")).json.data, []);
  });

  await t.test("a written batch and an interview batch take different students", async () => {
    const made = await call("admin", "POST", "", input);
    assert.equal(made.status, 201, JSON.stringify(made.json));
    written = made.json.data.id;
    interview = (await call("admin", "POST", "", { ...input, name: "Interview 1", type: "INTERVIEW", meetingUrl: null, applicationIds: [appTwo] })).json.data.id;
    assert.deepEqual(names(await call("admin", "GET", "/eligible?type=WRITTEN")), ["Ravi Two"]);
    assert.equal((await call("admin", "POST", `/${written}/students`, { applicationIds: [appOne] })).status, 409);
    assert.deepEqual(await summary(), { pending: 0, scheduled: 2, passed: 0, failed: 0 });
    const saved = await application(appOne);
    assert.equal(saved.examStatus.code, "SCHEDULED");
    assert.equal(saved.examType.code, "WRITTEN");
    assert.equal(saved.examAt.toISOString(), later);
    const [update] = await inOrg<any>(orgA, (tx) => tx.notification.findMany({ where: { userId: users.student.id } }));
    assert.match(update.payload.message, /meet\.example\.com\/abc/);
  });

  await t.test("other roles, other workspaces and other organizations are kept out", async () => {
    const [member] = (await detail(written)).students;
    const requests: Array<[string, string, unknown?]> = [
      ["GET", ""], ["GET", "/summary"], ["GET", "/students"], ["GET", "/eligible?type=WRITTEN"], ["GET", `/${written}`], ["POST", "", input],
      ["PUT", `/${written}`, { name: "X", examAt: later }], ["DELETE", `/${written}`], ["POST", `/${written}/students`, { applicationIds: [appTwo] }],
      ["DELETE", `/${written}/students/${member.id}`], ["POST", `/${written}/students/${member.id}/result`, { result: "PASSED" }],
      ["POST", `/${written}/students/${member.id}/move`, { toBatchId: interview }],
      ["POST", `/${written}/send-email`, { memberIds: [member.id] }], ["POST", `/${written}/whatsapp-opened`, { memberIds: [member.id] }],
    ];
    for (const [method, path, body] of requests) {
      for (const who of ["officer", "counsellor", "student"] as const) assert.equal((await call(who, method, path, body)).status, 403, `${who} ${method} ${path}`);
      assert.equal((await call("admin", method, path, body, { "x-test-workspace": "SAAS" })).status, 403);
      if (path.startsWith(`/${written}`)) assert.equal((await call("foreignAdmin", method, path, body)).status, 404, `foreign ${method} ${path}`);
    }
    for (const path of ["", "/students", "/eligible?type=WRITTEN"]) assert.deepEqual((await call("foreignAdmin", "GET", path)).json.data, []);
    assert.equal((await call("foreignAdmin", "POST", "", input)).status, 409);
    assert.equal(mails.length, 0);
  });

  await t.test("the link goes out by email and WhatsApp", async () => {
    const batch = await detail(written), [member] = batch.students;
    assert.match(member.whatsappUrl, /^https:\/\/wa\.me\/919000000000\?text=/);
    assert.match(decodeURIComponent(member.whatsappUrl), /Hello Asha One,[\s\S]*https:\/\/meet\.example\.com\/abc/);
    assert.doesNotMatch(batch.groupMessage, /Asha/);
    mailFails = true;
    assert.deepEqual((await call("admin", "POST", `/${written}/send-email`, { memberIds: [member.id] })).json.data, { sent: 0, failed: 1, noEmail: 0 });
    assert.equal((await detail(written)).students[0].emailSentAt, null);
    mailFails = false;
    assert.deepEqual((await call("admin", "POST", `/${written}/send-email`, { memberIds: [member.id] })).json.data, { sent: 1, failed: 0, noEmail: 0 });
    assert.equal(mails[0]!.to, "asha@test.invalid");
    assert.match(mails[0]!.text, /https:\/\/meet\.example\.com\/abc/);
    assert.equal((await call("admin", "POST", `/${written}/whatsapp-opened`, { memberIds: [member.id] })).status, 200);
    const after = (await detail(written)).students[0];
    assert.ok(after.emailSentAt && after.whatsappOpenedAt);
  });

  await t.test("nothing is sent without a link, or to a student of another batch", async () => {
    const batch = await detail(interview), [member] = batch.students;
    assert.ok(batch.sendBlocked);
    assert.equal(member.whatsappUrl, null);
    assert.equal((await call("admin", "POST", `/${interview}/send-email`, { memberIds: [member.id] })).status, 409);
    assert.equal((await call("admin", "POST", `/${written}/send-email`, { memberIds: [member.id] })).status, 409);
    assert.equal((await call("admin", "PUT", `/${interview}`, { name: "Interview 1", examAt: later, meetingUrl: "https://meet.example.com/two" })).status, 200);
    assert.deepEqual((await call("admin", "POST", `/${interview}/send-email`, { memberIds: [member.id] })).json.data, { sent: 0, failed: 0, noEmail: 1 });
  });

  await t.test("a new time clears the sent marks and reaches the application", async () => {
    const moved = new Date(Date.now() + 86_400_000 * 5).toISOString();
    assert.equal((await call("admin", "PUT", `/${written}`, { name: "Written 1", examAt: moved, meetingUrl: input.meetingUrl })).status, 200);
    const [member] = (await detail(written)).students;
    assert.deepEqual([member.emailSentAt, member.whatsappOpenedAt], [null, null]);
    assert.equal((await application(appOne)).examAt.toISOString(), moved);
  });

  await t.test("one student moves to another batch, and keeps the place when that is not possible", async () => {
    const other = (await call("admin", "POST", "", { ...input, name: "Written B", applicationIds: [appTwo] })).json.data.id;
    const [member] = (await detail(written)).students;
    const move = (from: string, memberId: string, toBatchId: string) => call("admin", "POST", `/${from}/students/${memberId}/move`, { toBatchId });
    assert.equal((await move(written, member.id, randomUUID())).status, 404);
    assert.equal((await move(written, member.id, written)).status, 400);
    // Ravi already has an interview, so the place in Written B stays.
    const [ravi] = (await detail(other)).students;
    assert.equal((await move(other, ravi.id, interview)).status, 409);
    assert.equal((await detail(other)).students.length, 1);
    const moved = await move(written, member.id, other);
    assert.equal(moved.status, 200, JSON.stringify(moved.json));
    assert.equal((await detail(written)).students.length, 0);
    assert.equal((await application(appOne)).examAt.toISOString(), later);
    const row = (await call("admin", "GET", "/students?search=Asha")).json.data[0];
    assert.deepEqual([row.examBatchId, row.memberId], [other, moved.json.data.id]);
    assert.equal((await move(other, row.memberId, written)).status, 200);
    assert.equal((await call("admin", "DELETE", `/${other}/students/${ravi.id}`)).status, 200);
    assert.equal((await call("admin", "DELETE", `/${other}`)).status, 200);
  });

  await t.test("results, a second try after a failure, and removing", async () => {
    const [member] = (await detail(written)).students;
    const result = (id: string, memberId: string, value: string) => call("admin", "POST", `/${id}/students/${memberId}/result`, { result: value });
    assert.equal((await result(written, member.id, "FAILED")).status, 200);
    assert.equal((await application(appOne)).examStatus.code, "FAILED");
    assert.deepEqual(await summary(), { pending: 0, scheduled: 1, passed: 0, failed: 1 });
    assert.equal((await call("admin", "DELETE", `/${written}/students/${member.id}`)).status, 409);
    const again = (await call("admin", "POST", "", { ...input, name: "Written 2" })).json.data.id;
    assert.equal((await result(written, member.id, "PASSED")).status, 409);
    const [second] = (await detail(again)).students;
    assert.equal((await call("admin", "DELETE", `/${again}`)).status, 409);
    assert.equal((await call("admin", "DELETE", `/${again}/students/${second.id}`)).status, 200);
    assert.equal((await application(appOne)).examStatus.code, "FAILED");
    assert.equal((await call("admin", "DELETE", `/${again}`)).status, 200);
    assert.equal((await result(written, member.id, "PASSED")).status, 200);
    assert.equal((await application(appOne)).examStatus.code, "PASSED");
    // The interview comes after the written exam.
    assert.deepEqual(names(await call("admin", "GET", "/eligible?type=INTERVIEW")), ["Asha One"]);
    assert.deepEqual(names(await call("admin", "GET", "/eligible?type=WRITTEN")), ["Ravi Two"]);
  });
});

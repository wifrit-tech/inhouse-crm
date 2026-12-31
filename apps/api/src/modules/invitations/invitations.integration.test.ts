import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { invitationRouter }, { errorHandler }, { prisma }] = await Promise.all([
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
const samara = randomUUID(), kazan = randomUUID(), passed = randomUUID(), failed = randomUUID();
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
app.use("/api/organization/invitations", invitationRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const request = (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${address.port}/api/organization/invitations${path}`, {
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
      for (const model of ["auditLog", "notification", "collegeApplicationHistory", "payment", "collegeApplication", "student", "branch", "college", "lookupValue", "roleGrant", "refreshToken", "user"])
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

test("the Invitation module", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `invitations-${organizationId}`, workspaceType: "SAAS" } });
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
    await tx.college.createMany({ data: [
      { id: samara, organizationId: orgA, name: "Samara University", city: "Samara", country: "Russia", collegeType: "SELF" },
      { id: kazan, organizationId: orgA, name: "Kazan University", city: "Kazan", country: "Kazakhstan" },
    ] });
    for (const [id, fullName, status] of [[one, "Asha One", "VERIFIED"], [two, "Ravi Two", "VERIFIED"], [unpaid, "Not Paid", "PENDING"]] as const) {
      await tx.student.create({ data: { id, organizationId: orgA, branchId, stateId: state.id, fullName, phone: "9000000000", email: id === one ? "asha@test.invalid" : null, userId: id === one ? users.student.id : null, dob: new Date("2005-01-01"), registrationNo: id, registrationId: id, registrationCompletedAt: status === "VERIFIED" ? new Date() : null } });
      await tx.payment.create({ data: { id: randomUUID(), organizationId: orgA, studentId: id, stage: "REGISTRATION", amount: 100, proofFileKey: "test.pdf", attemptNo: 1, status } });
    }
    for (const [id, studentId, collegeId, preference] of [[appOneSecond, one, kazan, 2], [appOne, one, samara, 1], [appTwo, two, kazan, 1], [appUnpaid, unpaid, samara, 1]] as const)
      await tx.collegeApplication.create({ data: { id, organizationId: orgA, studentId, collegeId, preference, slug: `invitation-${id}` } });
    await tx.lookupValue.createMany({ data: ["PENDING", "APPLIED", "RECEIVED", "REJECTED"].map((code) => ({ organizationId: orgA, category: "college_application.invitation_status", code, label: code })) });
    await tx.lookupValue.createMany({ data: [[passed, "PASSED"], [failed, "FAILED"]].map(([id, code]) => ({ id: id!, organizationId: orgA, category: "college_application.exam_status", code: code!, label: code! })) });
    // Asha and Ravi passed. The third student failed the exam.
    await tx.collegeApplication.updateMany({ where: { organizationId: orgA, id: { in: [appOne, appTwo] } }, data: { examStatusId: passed } });
    await tx.collegeApplication.updateMany({ where: { organizationId: orgA, id: appUnpaid }, data: { examStatusId: failed } });
  });
  const cloud = useFakeCloudinary(t);
  const summary = async () => { const { pending, requested, received } = (await call("admin", "GET", "/summary")).json.data; return { pending, requested, received }; };
  const status = (who: Who, applicationIds: string[], from: string, to: string, headers?: Record<string, string>) => call(who, "POST", "/status", { applicationIds, from, to }, headers);
  const application = (id: string) => inOrg<any>(orgA, (tx) => tx.collegeApplication.findUnique({ where: { id }, include: { invitationStatus: true } }));
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("letter")]);
  const dates = { entryDate: "2027-02-01", expiryDate: "2027-05-01" };
  const upload = async (who: Who, id: string, file = png, headers: Record<string, string> = {}, fields: Record<string, string> = dates) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    form.append("file", new Blob([new Uint8Array(file)], { type: "image/png" }), "letter.png");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/organization/invitations/${id}/file`, { method: "POST", headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...headers }, body: form });
    return response.status;
  };

  await t.test("only students who finished the exam are listed", async () => {
    assert.deepEqual(names(await call("admin", "GET", "")), ["Asha One", "Ravi Two"]);
    assert.deepEqual(names(await call("admin", "GET", `?collegeId=${samara}&status=PENDING`)), ["Asha One"]);
    assert.equal((await status("admin", [appOne, appUnpaid], "PENDING", "REQUESTED")).status, 409);
    assert.equal(await upload("admin", appUnpaid), 404);
    assert.deepEqual(await summary(), { pending: 2, requested: 0, received: 0 });
  });

  await t.test("other roles, other workspaces and other organizations are kept out", async () => {
    for (const who of ["officer", "counsellor", "student"] as const) {
      for (const path of ["", "/summary"]) assert.equal((await call(who, "GET", path)).status, 403, who);
      assert.equal((await status(who, [appOne], "PENDING", "REQUESTED")).status, 403, who);
      assert.equal((await call(who, "PUT", `/${appOne}/dates`, dates)).status, 403, who);
      assert.equal(await upload(who, appOne), 403, who);
    }
    const saas = { "x-test-workspace": "SAAS" };
    assert.equal((await call("admin", "GET", "", undefined, saas)).status, 403);
    assert.equal((await status("admin", [appOne], "PENDING", "REQUESTED", saas)).status, 403);
    assert.equal(await upload("admin", appOne, png, saas), 403);
    assert.deepEqual((await call("foreignAdmin", "GET", "")).json.data, []);
    assert.equal((await status("foreignAdmin", [appOne], "PENDING", "REQUESTED")).status, 409);
    assert.equal((await call("foreignAdmin", "PUT", `/${appOne}/dates`, dates)).status, 404);
    assert.equal(await upload("foreignAdmin", appOne), 404);
    assert.equal(cloud.files.size, 0);
  });

  await t.test("many requests are sent at once, and an old page changes nothing", async () => {
    assert.equal((await status("admin", [appOne, appTwo], "PENDING", "REQUESTED")).status, 200);
    assert.equal((await application(appOne)).invitationStatus.code, "APPLIED");
    assert.deepEqual(await summary(), { pending: 0, requested: 2, received: 0 });
    assert.equal((await status("admin", [appOne], "PENDING", "REQUESTED")).status, 409);
    const [note] = await inOrg<any>(orgA, (tx) => tx.notification.findMany({ where: { userId: users.student.id } }));
    assert.match(note.payload.message, /requested from Samara University/);
  });

  await t.test("nothing becomes Received without an entry date and a later expiry date", async () => {
    const wrong: Array<Record<string, string>> = [{}, { entryDate: dates.entryDate }, { expiryDate: dates.expiryDate }, { entryDate: "2027-02-01", expiryDate: "2027-02-01" }, { entryDate: "2027-02-01", expiryDate: "2027-01-01" }, { entryDate: "2027-02-31", expiryDate: "2027-05-01" }];
    for (const fields of wrong) {
      assert.equal(await upload("admin", appOne, png, {}, fields), 400, JSON.stringify(fields));
      assert.equal((await call("admin", "POST", "/status", { applicationIds: [appOne], from: "REQUESTED", to: "RECEIVED", dates: fields })).status, 400);
    }
    assert.equal((await status("admin", [appOne], "REQUESTED", "RECEIVED")).status, 400);
    assert.equal((await call("admin", "PUT", `/${appOne}/dates`, dates)).status, 409);
    assert.equal(cloud.files.size, 0);
    assert.deepEqual(await summary(), { pending: 0, requested: 2, received: 0 });
    // Without a file, the dates alone are enough.
    assert.equal((await call("admin", "POST", "/status", { applicationIds: [appTwo], from: "REQUESTED", to: "RECEIVED", dates })).status, 200);
    assert.equal((await application(appTwo)).invitationExpiryDate.toISOString().slice(0, 10), dates.expiryDate);
    assert.equal((await status("admin", [appTwo], "RECEIVED", "REQUESTED")).status, 200);
  });

  await t.test("the letter marks the invitation received, and a new file replaces it", async () => {
    assert.equal(await upload("admin", appOne, Buffer.from("not a document")), 415);
    assert.equal(await upload("admin", appOne), 201);
    const first = (await application(appOne)).invitationFileKey;
    assert.ok(first);
    assert.deepEqual(await summary(), { pending: 0, requested: 1, received: 1 });
    assert.equal(await upload("admin", appOne), 201);
    assert.notEqual((await application(appOne)).invitationFileKey, first);
    assert.equal(cloud.files.size, 1);
    assert.equal((await call("admin", "PUT", `/${appOne}/dates`, { ...dates, expiryDate: "2027-06-01" })).status, 200);
    const [row] = (await call("admin", "GET", "?status=RECEIVED")).json.data;
    assert.deepEqual([row.fullName, row.hasFile, row.entryDate, row.expiryDate], ["Asha One", true, "2027-02-01", "2027-06-01"]);
    assert.doesNotMatch(JSON.stringify(row), /invitationFileKey|cloudinary/i);
  });

  await t.test("the overview shows colleges, open requests and the latest changes", async () => {
    const data = (await call("admin", "GET", "/summary")).json.data;
    assert.equal(data.eligible, 2);
    const kazanRow = data.colleges.find(({ id }: any) => id === kazan);
    assert.deepEqual([kazanRow.pending, kazanRow.requested, kazanRow.received], [0, 1, 0]);
    assert.ok(kazanRow.oldestRequestedAt);
    assert.deepEqual(data.waiting.map(({ fullName }: any) => fullName), ["Ravi Two"]);
    assert.deepEqual([data.activity[0].student.fullName, data.activity[0].status, data.activity[0].actor], ["Asha One", "RECEIVED", "admin"]);
    const foreign = (await call("foreignAdmin", "GET", "/summary")).json.data;
    assert.deepEqual([foreign.eligible, foreign.colleges, foreign.waiting, foreign.activity], [0, [], [], []]);
  });

  await t.test("going back from Received takes the letter away", async () => {
    assert.equal((await status("admin", [appOne], "RECEIVED", "REQUESTED")).status, 200);
    const { invitationFileKey, invitationEntryDate, invitationExpiryDate } = await application(appOne);
    assert.deepEqual([invitationFileKey, invitationEntryDate, invitationExpiryDate], [null, null, null]);
    assert.equal(cloud.files.size, 0);
  });
});

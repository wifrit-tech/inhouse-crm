import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { admissionRoleApiBoundary }, { admissionRouter }, { paymentsRouter }, { studentRouter }, { studentStaffRouter }, { batchRouter }, { errorHandler }, { seedAdmissionLookups }, { prisma }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../payments/routes.js"),
  import("../student/routes.js"),
  import("../student/staff-routes.js"),
  import("../batches/routes.js"),
  import("../../lib/errors.js"),
  import("./lookup-seed.js"),
  import("../../lib/prisma.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const orgA = randomUUID(), orgB = randomUUID();
const user = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  asha: user(orgA, "ADMISSION"),
  ravi: user(orgA, "ADMISSION"),
  wrongCollege: user(orgA, "ADMISSION"),
  counsellor: user(orgA, "COUNSELLOR"),
  accounts: user(orgA, "ACCOUNTS"),
  studentOne: user(orgA, "STUDENT"),
  studentTwo: user(orgA, "STUDENT"),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
  foreignOfficer: user(orgB, "ADMISSION"),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
const shared = randomUUID(), solo = randomUUID();
const one = randomUUID(), two = randomUUID();
const sharedApp = randomUUID(), soloApp = randomUUID();
const paymentOne = randomUUID(), paymentTwo = randomUUID();
let countryId = "";

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

// Payment decisions can never be deleted, so this one record is not written. Everything else is real.
const originalTransaction = (prisma as any).$transaction;
(prisma as any).$transaction = (run: any, options: any) => typeof run !== "function"
  ? originalTransaction.call(prisma, run, options)
  : originalTransaction.call(prisma, (tx: any) => run(new Proxy(tx, {
      get: (target, key) => key === "paymentVerification" ? { create: async () => ({}) } : target[key],
    })), options);

const app = express();
// The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL.
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
  next();
});
app.use(express.json());
app.use(cookieParser());
app.use("/api", admissionRoleApiBoundary);
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/payments", paymentsRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/batches", batchRouter);
app.use("/api/student", studentRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const call = async (who: Who, method: string, path: string, body?: unknown) => {
  const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, json: await response.json().catch(() => null) as any };
};
const base = "/api/organization/admissions";

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["notification", "auditLog", "batchStudent", "batch", "studentUpdate", "collegeApplicationHistory", "collegeApplicationAssignmentHistory", "studentDocument", "paymentProof", "payment", "collegeApplication", "employeeCollegeAccess", "student", "branch", "college", "lookupValue", "roleGrant", "refreshToken", "user"])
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

test("shared applications, batches and student updates", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `shared-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      // Viewing batches is given to every staff role here, to prove that it does not allow changing them.
      const grants: Array<[string, string]> = [
        ...["CRM_ORGANIZATION_ADMIN", "ADMISSION", "COUNSELLOR", "ACCOUNTS"].flatMap((role): Array<[string, string]> => [[role, "batches:read"], [role, "batches:manage"]]),
        ...["CRM_ORGANIZATION_ADMIN", "ADMISSION"].flatMap((role): Array<[string, string]> => [[role, "applications:read"], [role, "applications:manage"], [role, "colleges:read"]]),
        ["ACCOUNTS", "payments:verify"],
      ];
      await tx.roleGrant.createMany({ data: grants.map(([role, permission]) => ({ id: randomUUID(), organizationId, role, permission, scope: "ALL" })) });
      await seedAdmissionLookups(tx, organizationId);
    });
  await inOrg(orgA, async (tx) => {
    countryId = (await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } })).id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZX" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `H-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    await tx.college.createMany({ data: [
      { id: shared, organizationId: orgA, name: "Shared College", city: "A", country: "Test" },
      { id: solo, organizationId: orgA, name: "Solo College", city: "B", country: "Test" },
    ] });
    await tx.employeeCollegeAccess.createMany({ data: [
      { organizationId: orgA, employeeId: users.asha.id, collegeId: shared },
      { organizationId: orgA, employeeId: users.ravi.id, collegeId: shared },
      { organizationId: orgA, employeeId: users.wrongCollege.id, collegeId: solo },
    ] });
    for (const [id, account, paymentId] of [[one, users.studentOne, paymentOne], [two, users.studentTwo, paymentTwo]] as const) {
      await tx.student.create({ data: { id, organizationId: orgA, userId: account.id, branchId, stateId: state.id, fullName: "Same Name", phone: "9000000000", registrationNo: id, registrationId: id } });
      await tx.payment.create({ data: { id: paymentId, organizationId: orgA, studentId: id, stage: "REGISTRATION", amount: 20010, proofFileKey: `student/${orgA}/${id}/payments/proof.pdf`, attemptNo: 1, status: "PENDING" } });
    }
    await tx.collegeApplication.createMany({ data: [
      { id: sharedApp, organizationId: orgA, studentId: one, collegeId: shared, preference: 1, slug: "same-name-shared-college" },
      { id: soloApp, organizationId: orgA, studentId: two, collegeId: solo, preference: 1, slug: "same-name-solo-college" },
    ] });
  });
  const canOpen = async (who: Who, id = sharedApp) => (await call(who, "GET", `${base}/applications/${id}`)).status === 200;

  await t.test("verifying the same payment twice, even at once, hands the student over once", async () => {
    const verify = (paymentId: string, utr: string) => call("accounts", "PATCH", `/api/organization/payments/${paymentId}/verify`, { decision: "VERIFIED", utr, amountPaid: 20000, remarks: "Internal: short by ten", reason: "Internal: short by ten" });
    const attempts = await Promise.all([verify(paymentOne, "UTRONE12345"), verify(paymentOne, "UTRONE12345")]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409], JSON.stringify(attempts));
    assert.equal((await verify(paymentOne, "UTRONE12345")).status, 409);
    assert.equal((await verify(paymentTwo, "UTRTWO12345")).status, 200);
    const state = await inOrg(orgA, async (tx) => ({
      applications: await tx.collegeApplication.findMany({ where: { organizationId: orgA }, orderBy: { slug: "asc" }, select: { id: true, assignedToId: true } }),
      available: await tx.notification.findMany({ where: { organizationId: orgA, type: "admission.application_available" }, select: { userId: true } }),
      assigned: await tx.notification.findMany({ where: { organizationId: orgA, type: "admission.application_assigned" }, select: { userId: true } }),
      history: await tx.collegeApplicationAssignmentHistory.count({ where: { organizationId: orgA } }),
    }));
    assert.deepEqual(state.applications, [{ id: sharedApp, assignedToId: null }, { id: soloApp, assignedToId: users.wrongCollege.id }]);
    assert.deepEqual(state.available.map(({ userId }: any) => userId).sort(), [users.asha.id, users.ravi.id].sort());
    assert.deepEqual(state.assigned, [{ userId: users.wrongCollege.id }]);
    assert.equal(state.history, 1);
  });

  await t.test("every eligible officer sees and updates an unassigned application, with contact details", async () => {
    for (const who of ["asha", "ravi"] as const) {
      const detail = (await call(who, "GET", `${base}/applications/${sharedApp}`)).json.data;
      assert.equal(detail.student.email, `${users.studentOne.id}@test.invalid`, "the login email fills an empty student email");
      assert.equal(detail.student.phone, "9000000000");
      assert.equal(detail.assignedTo, null);
      assert.deepEqual(detail.eligibleOfficers.map(({ name }: any) => name), ["asha", "ravi"]);
      assert.equal("employeeAccess" in detail.college, false);
      assert.equal((await call(who, "PATCH", `${base}/applications/${sharedApp}/exam`, { examStatus: "SCHEDULED", remarks: "Internal officer note" })).status, 200);
      assert.equal((await call(who, "GET", `${base}/portal/applications`)).json.data.length, 1);
    }
    const list = (await call("admin", "GET", `${base}/applications`)).json.data;
    assert.deepEqual(list.find(({ id }: any) => id === sharedApp).eligibleOfficers.map(({ name }: any) => name), ["asha", "ravi"]);
    assert.equal(list.find(({ id }: any) => id === soloApp).assignedTo.name, "wrongCollege");
  });

  await t.test("officers of other colleges and other organizations are denied", async () => {
    for (const who of ["wrongCollege", "foreignOfficer", "foreignAdmin"] as const) {
      assert.equal(await canOpen(who), false, who);
      assert.equal((await call(who, "GET", `${base}/applications/by-slug/same-name-shared-college`)).status, 404, who);
      assert.ok([403, 404].includes((await call(who, "PATCH", `${base}/applications/${sharedApp}/exam`, { examStatus: "SCHEDULED" })).status), who);
      const search = (await call(who, "GET", `${base}/applications?search=Shared`)).json.data;
      assert.deepEqual(search, [], `${who} cannot find it by searching`);
    }
    assert.equal(await canOpen("studentOne"), false);
  });

  await t.test("a slug opens the same application for people with access", async () => {
    for (const who of ["admin", "asha"] as const)
      assert.deepEqual((await call(who, "GET", `${base}/applications/by-slug/same-name-shared-college`)).json.data, { id: sharedApp, slug: "same-name-shared-college", studentId: one });
  });

  await t.test("assigning one officer hides the application from the others", async () => {
    assert.equal((await call("admin", "POST", `${base}/applications/${sharedApp}/assignment`, { assigneeId: users.asha.id })).status, 200);
    assert.equal(await canOpen("asha"), true);
    assert.equal(await canOpen("admin"), true);
    assert.equal(await canOpen("ravi"), false);
    assert.deepEqual((await call("ravi", "GET", `${base}/portal/applications`)).json.data, []);
    assert.equal((await call("ravi", "GET", `${base}/portal/students/${one}`)).status, 404);
    assert.ok([403, 404].includes((await call("ravi", "PATCH", `${base}/applications/${sharedApp}/exam`, { examStatus: "SCHEDULED" })).status));
    const detail = (await call("asha", "GET", `${base}/applications/${sharedApp}`)).json.data;
    assert.deepEqual(detail.eligibleOfficers, []);
  });

  let first = "", second = "";
  await t.test("viewing batches does not allow changing them", async () => {
    const batch = { batchNo: "1", name: "April 2027", collegeId: shared, destination: "Tokyo", departureDate: "2027-04-02", capacity: 1 };
    for (const who of ["asha", "counsellor", "accounts", "studentOne"] as const) {
      assert.equal((await call(who, "GET", "/api/organization/batches")).status, who === "studentOne" ? 403 : 200, who);
      assert.equal((await call(who, "POST", "/api/organization/batches", batch)).status, 403, who);
      assert.equal((await call(who, "PUT", `/api/organization/students/${one}/batch`, { batchId: null })).status, 403, who);
    }
    const created = await call("admin", "POST", "/api/organization/batches", batch);
    assert.equal(created.status, 201, JSON.stringify(created.json));
    first = created.json.data.id;
    assert.equal((await call("admin", "POST", "/api/organization/batches", { ...batch, batchNo: "2", name: "april 2027" })).status, 409);
    assert.equal((await call("admin", "POST", "/api/organization/batches", { ...batch, name: "X" })).status, 409, "the Batch No is unique");
    assert.equal((await call("admin", "POST", "/api/organization/batches", { ...batch, batchNo: "3", name: "X", organizationId: orgB })).status, 400);
    assert.equal((await call("admin", "POST", "/api/organization/batches", { ...batch, batchNo: "3", name: "X", capacity: 0 })).status, 400);
    second = (await call("admin", "POST", "/api/organization/batches", { ...batch, batchNo: "2", name: "May 2027", capacity: 5 })).json.data.id;
    assert.deepEqual((await call("foreignAdmin", "GET", "/api/organization/batches")).json.data, []);
  });

  const setBatch = (who: Who, studentId: string, batchId: string | null) => call(who, "PUT", `/api/organization/students/${studentId}/batch`, { batchId });
  await t.test("a batch is assigned, changed and removed within its capacity and organization", async () => {
    assert.equal((await setBatch("foreignAdmin", one, first)).status, 404);
    const foreignCollege = randomUUID();
    await inOrg(orgB, (tx) => tx.college.create({ data: { id: foreignCollege, organizationId: orgB, name: "Foreign College", city: "C", country: "Test" } }));
    const foreignBatch = (await call("foreignAdmin", "POST", "/api/organization/batches", { batchNo: "1", name: "Foreign", collegeId: foreignCollege, departureDate: "2027-01-01" })).json.data.id;
    assert.equal((await setBatch("admin", one, foreignBatch)).status, 404);
    assert.equal((await setBatch("admin", two, first)).status, 409, "the student has no application to the batch's college");
    await inOrg(orgA, (tx) => tx.collegeApplication.create({ data: { id: randomUUID(), organizationId: orgA, studentId: two, collegeId: shared, preference: 2, slug: "same-name-shared-college-2" } }));

    // Both students ask for the last place at the same moment.
    const race = await Promise.all([setBatch("admin", one, first), setBatch("admin", two, first)]);
    assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409], JSON.stringify(race));
    const winner = race[0]!.status === 200 ? one : two;
    if (winner === two) {
      assert.equal((await setBatch("admin", two, null)).status, 200);
      assert.equal((await setBatch("admin", one, first)).status, 200);
    }
    assert.equal((await call("admin", "GET", `${base}/applications/${sharedApp}`)).json.data.student.batch.name, "April 2027");
    assert.equal((await setBatch("admin", one, second)).status, 200);
    assert.equal((await setBatch("admin", one, first)).status, 200, "a student can return to an earlier batch");
    assert.equal((await setBatch("admin", one, first)).status, 200, "saving the same batch changes nothing");
    const links = await inOrg<any[]>(orgA, (tx) => tx.batchStudent.findMany({ where: { organizationId: orgA, studentId: one }, select: { batchId: true, cancelledAt: true } }));
    assert.equal(links.length, 2, "the earlier batch is kept as cancelled");
    assert.deepEqual(links.filter(({ cancelledAt }: any) => !cancelledAt).map(({ batchId }: any) => batchId), [first]);
    assert.equal((await setBatch("admin", one, null)).status, 200);
    assert.equal((await call("admin", "GET", "/api/organization/batches")).json.data.find(({ id }: any) => id === first).studentCount, 0);
    assert.ok(await inOrg<number>(orgA, (tx) => tx.auditLog.count({ where: { organizationId: orgA, recordId: one, action: { startsWith: "student.batch_" } } })) >= 4);
  });

  await t.test("a student who paid only a part cannot join a batch", async () => {
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: two }, data: { registrationCompletedAt: null } }));
    assert.equal((await setBatch("admin", two, second)).status, 404);
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: two }, data: { registrationCompletedAt: new Date() } }));
  });

  await t.test("the tracker counts an application as submitted once it was sent to the college", async () => {
    const preference = async () => (await call("studentOne", "GET", "/api/student/me")).json.data.preferences[0];
    assert.equal((await call("asha", "PATCH", `${base}/applications/${sharedApp}/visa`, { status: "APPLIED" })).status, 200);
    assert.equal((await preference()).isSubmitted, false, "an applied visa is not a submitted application");
    for (const status of ["READY_FOR_SUBMISSION", "APPLIED"])
      assert.equal((await call("asha", "PATCH", `${base}/applications/${sharedApp}/status`, { status })).status, 200);
    assert.equal((await preference()).isSubmitted, true);
    assert.equal((await call("asha", "PATCH", `${base}/applications/${sharedApp}/status`, { status: "ON_HOLD" })).status, 200);
    assert.equal((await preference()).isSubmitted, true, "On Hold after submission stays submitted");
  });

  await t.test("students read only their own updates, without internal remarks", async () => {
    await inOrg(orgA, async (tx) => {
      const type = await tx.lookupValue.findFirst({ where: { organizationId: orgA, category: "payment.verification_decision" } });
      await tx.studentUpdate.create({ data: { organizationId: orgA, studentId: one, typeId: type.id, title: "Hidden", message: "Hidden staff update", visibleToStudent: false, createdById: users.admin.id } });
      await tx.notification.create({ data: { organizationId: orgA, userId: users.studentOne.id, type: "staff.only", payload: { message: "Unlisted notice" } } });
      await tx.studentDocument.create({ data: { organizationId: orgA, studentId: one, kind: "UPLOAD", version: 1, fileKey: "file", fileName: "marks.pdf", mimeType: "application/pdf", uploadedById: users.studentOne.id, remarks: "Internal document note" } });
    });
    const feed = (await call("studentOne", "GET", "/api/student/me/updates")).json.data;
    const text = JSON.stringify(feed);
    for (const secret of ["Internal", "Hidden", "Unlisted", users.asha.id, users.studentTwo.id])
      assert.equal(text.includes(secret), false, secret);
    const types = new Set(feed.updates.map(({ type }: any) => type));
    for (const type of ["PAYMENT", "EXAM", "BATCH", "DOCUMENT"]) assert.ok(types.has(type), `${type} is in ${[...types]}`);
    const dates = feed.updates.map(({ createdAt }: any) => createdAt);
    assert.deepEqual(dates, [...dates].sort().reverse(), "newest first");
    assert.equal(feed.unreadCount, feed.updates.length);
    const portal = (await call("studentOne", "GET", "/api/student/me")).json.data;
    assert.equal(JSON.stringify(portal).includes("Internal"), false);

    const other = (await call("studentTwo", "GET", "/api/student/me/updates")).json.data;
    assert.equal(other.updates.some(({ type }: any) => type === "EXAM"), false);
    for (const who of ["admin", "asha", "counsellor", "foreignAdmin"] as const)
      assert.equal((await call(who, "GET", "/api/student/me/updates")).status, 403, who);

    const newest = feed.updates[0].createdAt, older = feed.updates.at(-1).createdAt;
    assert.equal((await call("studentOne", "POST", "/api/student/me/updates/seen", { through: newest })).status, 200);
    assert.equal((await call("studentOne", "GET", "/api/student/me/updates")).json.data.unreadCount, 0);
    assert.equal((await call("studentOne", "POST", "/api/student/me/updates/seen", { through: older })).status, 200);
    assert.equal((await call("studentOne", "GET", "/api/student/me/updates")).json.data.unreadCount, 0, "seen never moves back");
    assert.equal((await call("studentTwo", "GET", "/api/student/me/updates")).json.data.unreadCount, other.updates.length, "each student has their own count");
    assert.equal((await setBatch("admin", one, second)).status, 200);
    const later = (await call("studentOne", "GET", "/api/student/me/updates")).json.data;
    assert.equal(later.unreadCount, 1);
    assert.equal(later.updates[0].type, "BATCH");
    assert.match(later.updates[0].description, /May 2027/);
  });
});

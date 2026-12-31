import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { BATCH_ACTION_PERMISSIONS } from "@crm/shared";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { admissionRoleApiBoundary }, { admissionRouter }, { studentStaffRouter }, { batchRouter }, { errorHandler }, { seedAdmissionLookups }, { prisma }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("../admissions/routes.js"),
  import("../student/staff-routes.js"),
  import("./routes.js"),
  import("../../lib/errors.js"),
  import("../admissions/lookup-seed.js"),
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
const samara = randomUUID(), kazan = randomUUID();
const one = randomUUID(), two = randomUUID(), other = randomUUID(), unpaid = randomUUID();
const appOne = randomUUID();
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
app.use("/api", admissionRoleApiBoundary);
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/batches", batchRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const root = "/api/organization/batches";
const request = (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${address.port}${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
const call = async (...args: Parameters<typeof request>) => {
  const response = await request(...args);
  return { status: response.status, json: await response.json().catch(() => null) as any };
};
const ids = (result: { json: any }) => result.json.data.map(({ studentId }: any) => studentId).sort();

const allow = (who: Who, permissions: readonly string[]) => inOrg(orgA, (tx) => tx.userPermission.createMany({
  data: permissions.map((permissionId) => ({ id: randomUUID(), organizationId: orgA, userId: users[who].id, permissionId, effect: "ALLOW", grantedBy: users.admin.id })),
}));
const revoke = (who: Who) => inOrg(orgA, (tx) => tx.userPermission.deleteMany({ where: { organizationId: orgA, userId: users[who].id } }));

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["notification", "auditLog", "batchStudent", "batch", "collegeApplicationHistory", "collegeApplicationAssignmentHistory", "payment", "collegeApplication", "student", "branch", "college", "lookupValue", "userPermission", "roleGrant", "refreshToken", "user"])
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

test("the Batch module", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `batches-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      // As after the migration: only the Organization Admin holds batch permissions through a role.
      await tx.roleGrant.createMany({ data: [
        ...["batches:read", ...BATCH_ACTION_PERMISSIONS, "applications:read", "applications:manage"].map((permission) => ["CRM_ORGANIZATION_ADMIN", permission]),
        ["ADMISSION", "applications:read"],
      ].map(([role, permission]) => ({ id: randomUUID(), organizationId, role, permission, scope: "ALL" })) });
      await seedAdmissionLookups(tx, organizationId);
    });
  await inOrg(orgA, async (tx) => {
    countryId = (await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } })).id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZX" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `B-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    await tx.college.createMany({ data: [
      { id: samara, organizationId: orgA, name: "Samara University", city: "Samara", country: "Russia" },
      { id: kazan, organizationId: orgA, name: "Kazan University", city: "Kazan", country: "Kazakhstan" },
    ] });
    for (const [id, fullName, collegeId, status] of [[one, "Asha One", samara, "VERIFIED"], [two, "Ravi Two", samara, "VERIFIED"], [other, "Other College", kazan, "VERIFIED"], [unpaid, "Not Paid", samara, "PENDING"]] as const) {
      await tx.student.create({ data: { id, organizationId: orgA, branchId, stateId: state.id, fullName, phone: "9000000000", registrationNo: id, registrationId: id, registrationCompletedAt: status === "VERIFIED" ? new Date() : null } });
      await tx.payment.create({ data: { id: randomUUID(), organizationId: orgA, studentId: id, stage: "REGISTRATION", amount: 100, proofFileKey: `student/${orgA}/${id}/payments/proof.pdf`, attemptNo: 1, status } });
      await tx.collegeApplication.create({ data: { id: id === one ? appOne : randomUUID(), organizationId: orgA, studentId: id, collegeId, preference: 1, slug: `batch-${id}` } });
    }
  });

  const input = { batchNo: "13", name: "SAMARA 8th BATCH", collegeId: samara, departureDate: "2026-12-22" };
  let batchId = "";

  await t.test("nobody except the Organization Admin gets the module automatically", async () => {
    const created = await call("admin", "POST", root, { ...input, managedById: users.officer.id });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    batchId = created.json.data.id;
    assert.equal(created.json.data.flyStatus, "NOT_FLY");
    // Being "Who Manage" gives the officer nothing.
    for (const who of ["officer", "counsellor", "student"] as const)
      for (const path of ["", "/summary", "/reference-data", "/students/assigned", "/students/final", "/students/apply", "/export/batches?format=csv", `/${batchId}/history`, "/permission-history"])
        assert.equal((await call(who, "GET", `${root}${path}`)).status, 403, `${who} ${path}`);
  });

  await t.test("SAAS workspaces and other organizations cannot reach a batch", async () => {
    assert.equal((await call("admin", "GET", root, undefined, { "x-test-workspace": "SAAS" })).status, 403);
    assert.deepEqual((await call("foreignAdmin", "GET", root)).json.data, []);
    assert.equal((await call("foreignAdmin", "PUT", `${root}/${batchId}`, { ...input, flyStatus: "FLY" })).status, 404);
    assert.equal((await call("foreignAdmin", "DELETE", `${root}/${batchId}`)).status, 404);
    assert.equal((await call("foreignAdmin", "GET", `${root}/${batchId}/history`)).status, 404);
    assert.equal((await call("foreignAdmin", "POST", `${root}/${batchId}/students`, { studentIds: [one] })).status, 404);
  });

  await t.test("each action needs its own permission, for Admission staff and for other employees", async () => {
    for (const who of ["officer", "counsellor"] as const) {
      await allow(who, ["batches:read"]);
      assert.equal((await call(who, "GET", root)).status, 200, who);
      assert.deepEqual((await call(who, "GET", `${root}/reference-data`)).json.data.employees, [], "the employee list is for the Admin");
      const denied: Array<[string, string, unknown?]> = [
        ["POST", root, { ...input, batchNo: "14", name: "New" }],
        ["PUT", `${root}/${batchId}`, { ...input, flyStatus: "FLY" }],
        ["DELETE", `${root}/${batchId}`],
        ["GET", `${root}/${batchId}/eligible-students`],
        ["POST", `${root}/${batchId}/students`, { studentIds: [one] }],
        ["POST", `${root}/${batchId}/students/remove`, { studentIds: [one] }],
        ["POST", `${root}/${batchId}/students/${one}/luggage`],
        ["GET", `${root}/students/apply`],
        ["GET", `${root}/export/batches?format=csv`],
        ["GET", `${root}/permission-history`],
      ];
      for (const [method, path, body] of denied) assert.equal((await call(who, method, path, body)).status, 403, `${who} ${method} ${path}`);

      await allow(who, BATCH_ACTION_PERMISSIONS);
      assert.equal((await call(who, "PUT", `${root}/${batchId}`, { ...input, flyStatus: "NOT_FLY" })).status, 200, who);
      assert.equal((await call(who, "PUT", `${root}/${batchId}`, { ...input, flyStatus: "NOT_FLY", managedById: null })).status, 403, "only the Admin changes Who Manage");
      assert.equal((await call(who, "GET", `${root}/${batchId}/eligible-students`)).status, 200, who);
      assert.equal((await call(who, "GET", `${root}/students/apply`)).status, 200, who);
      assert.equal((await call(who, "GET", `${root}/permission-history`)).status, 403, who);
      assert.equal((await call(who, "PUT", `/api/organization/students/${one}/batch`, { batchId })).status, 403, "the drawer route stays with the Admin");
      if (who === "officer")
        for (const path of ["/api/organization/leads", "/api/organization/payments", "/api/organization/students", "/api/organization/employees", "/api/organization/colleges"])
          assert.equal((await call(who, "GET", path)).status, 403, `batch permissions do not open ${path}`);

      await revoke(who);
      assert.equal((await call(who, "GET", root)).status, 403, `${who} after the permissions are removed`);
    }
  });

  await t.test("only paid students of the batch's college who are not in a batch can be added", async () => {
    assert.deepEqual(ids(await call("admin", "GET", `${root}/${batchId}/eligible-students`)), [one, two].sort());
    for (const [studentId, reason] of [[other, "another college"], [unpaid, "not paid"]] as const)
      assert.equal((await call("admin", "POST", `${root}/${batchId}/students`, { studentIds: [one, studentId] })).status, 409, reason);
    assert.equal((await call("admin", "GET", `${root}/summary`)).json.data.assignedStudents, 0, "a refused request adds nobody");
    assert.equal((await call("admin", "POST", `${root}/${batchId}/students`, { studentIds: [one, two] })).status, 200);
    assert.equal((await call("admin", "POST", `${root}/${batchId}/students`, { studentIds: [one] })).status, 409, "already in a batch");
    assert.deepEqual(ids(await call("admin", "GET", `${root}/${batchId}/eligible-students`)), []);
    assert.deepEqual(ids(await call("admin", "GET", `${root}/students/apply?assignment=UNASSIGNED`)), [other]);
  });

  await t.test("a student moves to the Final List when all three steps are done, and back again", async () => {
    const setTicket = (code: string) => inOrg(orgA, async (tx) => {
      const status = await tx.lookupValue.findFirst({ where: { organizationId: orgA, category: "TICKET_STATUS", code } });
      await tx.student.update({ where: { id: one }, data: { ticketStatusId: status.id, departureAt: new Date("2026-12-22T20:00:00Z") } });
    });
    const update = (kind: string, body: unknown) => call("admin", "PATCH", `/api/organization/admissions/applications/${appOne}/${kind}`, body);
    // Outside the Admission role, the invitation opens only after the letter and the exam.
    await inOrg(orgA, async (tx) => {
      const find = (category: string, code: string) => tx.lookupValue.findFirst({ where: { organizationId: orgA, category, code } });
      await tx.collegeApplication.update({ where: { id: appOne }, data: {
        statusId: (await find("college_application.status", "ADMISSION_LETTER_RECEIVED")).id,
        examStatusId: (await find("college_application.exam_status", "COMPLETED")).id,
      } });
    });
    const lists = async () => [ids(await call("admin", "GET", `${root}/students/assigned`)), ids(await call("admin", "GET", `${root}/students/final`))];
    assert.deepEqual(await lists(), [[one, two].sort(), []]);
    assert.equal((await update("invitation", { status: "RECEIVED", entryDate: "2026-12-20" })).status, 200);
    assert.equal((await update("visa", { status: "RECEIVED", receivedOn: "today" })).status, 400);
    assert.equal((await update("visa", { status: "RECEIVED" })).status, 200);
    assert.deepEqual(await lists(), [[one, two].sort(), []]);
    await setTicket("BOOKED");
    assert.deepEqual(await lists(), [[two], [one]]);
    const [row] = (await call("admin", "GET", `${root}/students/final`)).json.data;
    assert.equal(row.entryDate.slice(0, 10), "2026-12-20");
    assert.match(row.visa.text, /90 days left/);
    // 20:00 in UTC is already the next day in India.
    assert.deepEqual(ids(await call("admin", "GET", `${root}/students/final?flyDateFrom=2026-12-23&flyDateTo=2026-12-23`)), [one]);
    assert.deepEqual(ids(await call("admin", "GET", `${root}/students/final?flyDateTo=2026-12-22`)), []);
    assert.deepEqual((await call("admin", "GET", `${root}/summary`)).json.data, { totalBatches: 1, fly: 0, notFly: 1, assignedStudents: 1, finalStudents: 1 });
    // A status change without the date keeps the date.
    assert.equal((await update("invitation", { status: "PENDING" })).status, 200);
    assert.deepEqual(await lists(), [[one, two].sort(), []]);
    assert.equal((await update("invitation", { status: "RECEIVED" })).status, 200);
    assert.equal((await call("admin", "GET", `${root}/students/final`)).json.data[0].entryDate.slice(0, 10), "2026-12-20");
    await setTicket("CANCELLED");
    assert.deepEqual(await lists(), [[one, two].sort(), []]);
  });

  await t.test("search, filters, sorting and pages are applied by the server", async () => {
    const list = async (query: string) => ids(await call("admin", "GET", `${root}/students/assigned?${query}`));
    assert.deepEqual(await list("search=asha"), [one]);
    assert.deepEqual(await list(`search=${two.slice(0, 13)}`), [two]);
    assert.deepEqual(await list("countries=Russia"), [one, two].sort());
    assert.deepEqual(await list(`collegeIds=${kazan}`), []);
    assert.deepEqual(await list(`batchIds=${batchId}&visa=RECEIVED`), [one]);
    assert.deepEqual(await list("sourceTypes=AGENT"), []);
    const page = await call("admin", "GET", `${root}/students/assigned?sort=fullName&order=desc&pageSize=1&page=1`);
    assert.deepEqual(ids(page), [two]);
    assert.equal(page.json.meta.total, 2);
    assert.equal(page.json.meta.totalPages, 2);
    assert.equal((await call("admin", "GET", `${root}/students/assigned?unknown=1`)).status, 400);
    for (const sort of ["leadId", "counsellor", "source", "branch", "registrationId", "fatherName", "country", "college", "batch", "assignedAt", "status", "invitation", "visa", "ticket"])
      assert.equal((await call("admin", "GET", `${root}/students/apply?sort=${sort}`)).status, 200, sort);
    for (const sort of ["batchNo", "name", "college", "departureDate", "studentCount", "flyStatus", "managedBy"])
      assert.equal((await call("admin", "GET", `${root}?sort=${sort}&order=desc`)).status, 200, sort);
    assert.equal((await call("admin", "GET", `${root}?withStudents=ASSIGNED`)).json.data.length, 1);
    assert.equal((await call("admin", "GET", `${root}?withStudents=FINAL`)).json.data.length, 0);
    assert.equal((await call("admin", "GET", `${root}?flyStatus=FLY`)).json.data.length, 0);
    assert.equal((await call("admin", "GET", `${root}?batchDateFrom=2026-12-22&batchDateTo=2026-12-22&managerIds=${users.officer.id}`)).json.data.length, 1);
  });

  await t.test("exports hold the filtered rows and the chosen columns", async () => {
    const download = async (query: string) => Buffer.from(await (await request("admin", "GET", `${root}/export/assigned?${query}`)).arrayBuffer());
    const csv = (await download("format=csv&search=asha&columns=fullName,batch")).toString("utf8");
    assert.equal(csv, '\uFEFF"#","Student Name","Batch Name"\r\n"1","Asha One","13 - SAMARA 8th BATCH"\r\n');
    assert.equal((await download("format=xlsx")).subarray(0, 2).toString(), "PK");
    assert.equal((await download("format=pdf")).subarray(0, 5).toString(), "%PDF-");
    for (const list of ["batches", "apply", "final"])
      assert.equal((await request("admin", "GET", `${root}/export/${list}?format=csv`)).status, 200, list);
  });

  await t.test("a batch with students cannot be deleted, and removing students keeps their records", async () => {
    const blocked = await call("admin", "DELETE", `${root}/${batchId}`);
    assert.equal(blocked.status, 409);
    assert.equal((await call("admin", "PUT", `${root}/${batchId}`, { ...input, collegeId: kazan, flyStatus: "FLY" })).status, 409, "the students do not belong to that college");
    assert.equal((await call("admin", "POST", `${root}/${batchId}/students/remove`, { studentIds: [one, two] })).status, 200);
    assert.equal((await call("admin", "POST", `${root}/${batchId}/students/remove`, { studentIds: [one] })).status, 409);
    assert.equal(await inOrg<number>(orgA, (tx) => tx.student.count({ where: { organizationId: orgA } })), 4);
    const history = (await call("admin", "GET", `${root}/${batchId}/history?pageSize=100`)).json;
    const actions = history.data.map(({ action }: any) => action);
    for (const [action, count] of [["batch.created", 1], ["batch.manager_changed", 1], ["batch.student_added", 2], ["batch.student_removed", 2]] as const)
      assert.equal(actions.filter((item: string) => item === action).length, count, action);
    assert.ok(history.data.every(({ actor, createdAt }: any) => actor && createdAt));
    assert.equal((await call("admin", "DELETE", `${root}/${batchId}`)).status, 200);
    assert.deepEqual((await call("admin", "GET", root)).json.data, []);
  });
});

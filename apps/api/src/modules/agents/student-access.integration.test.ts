import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { prisma, runWithTenant }, { errorHandler }, { admissionRoleApiBoundary }, { agentRouter }, { agentStudentRouter }, { getAgentStudentImportBatch }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("./student-routes.js"),
  import("./import-service.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

const orgA = randomUUID();
const orgB = randomUUID();
const user = (organizationId: string, role: string, permissions: string[] = []) => ({ id: randomUUID(), organizationId, role, permissions });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  /** Admission employee whom an admin granted agents:manage. */
  manager: user(orgA, "ADMISSION", ["agents:manage"]),
  /** Two Admission employees without agents:manage. */
  staff: user(orgA, "ADMISSION"),
  other: user(orgA, "ADMISSION"),
  counsellor: user(orgA, "COUNSELLOR", ["agents:manage", "students:read", "students:write"]),
  accounts: user(orgA, "ACCOUNTS", ["agents:manage"]),
  student: user(orgA, "STUDENT"),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
  foreignManager: user(orgB, "ADMISSION", ["agents:manage"]),
  foreignStaff: user(orgB, "ADMISSION"),
};
type Who = keyof typeof users;
const outsiders = ["counsellor", "accounts", "student"] as const;
const foreigners = ["foreignAdmin", "foreignManager", "foreignStaff"] as const;
const tokens = new Map<Who, string>();
const agents = { [orgA]: randomUUID(), [orgB]: randomUUID() };
const branches = { [orgA]: randomUUID(), [orgB]: randomUUID() };
const statuses = { first: randomUUID(), second: randomUUID(), inactive: randomUUID(), otherCategory: randomUUID() };
let countryId = "";
let stateId = "";
let baseUrl = "";

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

const app = express();
// The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL.
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
  next();
});
app.use(express.json());
app.use(cookieParser());
app.use("/api", admissionRoleApiBoundary);
app.use("/api/organization/admissions/agents", agentRouter);
app.use("/api/organization/admissions/agent-students", agentStudentRouter);
app.use(errorHandler);
const server = app.listen(0);

const request = (who: Who, path: string, method = "GET", body?: unknown) => fetch(`${baseUrl}${path}`, {
  method,
  headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) },
  ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
});
const agentStudents = (who: Who, path = "", method = "GET", body?: unknown) => request(who, `/api/organization/admissions/agent-students${path}`, method, body);
const referenceData = (who: Who) => request(who, "/api/organization/admissions/agents/reference-data");
const dataOf = async (response: Response, status = 200) => {
  assert.equal(response.status, status, await response.clone().text());
  return ((await response.json()) as { data: any }).data;
};
const idsOf = async (who: Who, path = "") => ((await dataOf(await agentStudents(who, path))) as Array<{ id: string }>).map(({ id }) => id).sort();

let nextPhone = 9_100_000_000;
const newPhone = () => String(nextPhone++);
const studentBody = (organizationId: string, extra: Record<string, unknown> = {}) => ({
  firstName: "Asha", phone: newPhone(), dob: "2004-05-06", branchId: branches[organizationId], stateId, agentId: agents[organizationId], ...extra,
});
const csv = (who: Who, phones: string[], assigneeId?: string, organizationId = users[who].organizationId) => {
  const form = new FormData();
  const rows = phones.map((phone) => `Ravi,${phone},2004-05-06,${branches[organizationId]},${stateId}`);
  form.append("file", new Blob([["First Name,Mobile,Date of Birth,Branch,State", ...rows].join("\n")], { type: "text/csv" }), "students.csv");
  form.append("defaultAgentId", agents[organizationId]!);
  if (assigneeId) form.append("defaultAssigneeId", assigneeId);
  return agentStudents(who, "/import", "POST", form);
};
const addStudentRow = (data: Record<string, unknown> = {}) => inOrg(orgA, async (tx) => {
  const id = randomUUID();
  await tx.student.create({ data: { id, organizationId: orgA, branchId: branches[orgA], stateId, fullName: `Existing ${id}`, phone: newPhone(), email: `${id}@private.invalid`, registrationNo: id, registrationId: id, ...data } });
  return tx.student.findUnique({ where: { id } }) as Promise<{ id: string; phone: string; email: string; fullName: string }>;
});
const studentRow = (id: string) => inOrg(orgA, (tx) => tx.student.findUnique({ where: { id } })) as Promise<Record<string, unknown>>;
const verifyPayment = (studentId: string) => inOrg(orgA, (tx) => tx.payment.create({ data: { organizationId: orgA, studentId, stage: "REGISTRATION", amount: 1, proofFileKey: "test", attemptNo: 1, status: "VERIFIED" } }));
/** Imports one row that matches an existing student and returns its pending review. */
const reviewFor = async (who: Who, matched: { id: string; phone: string }) => {
  assert.equal((await dataOf(await csv(who, [matched.phone], who === "admin" ? users.staff.id : undefined), 201)).review, 1);
  const reviews = (await dataOf(await agentStudents(who, "/duplicate-review?pageSize=100"))) as Array<{ id: string; matchedStudentId: string }>;
  const review = reviews.find(({ matchedStudentId }) => matchedStudentId === matched.id);
  assert.ok(review, "the uploader sees the pending review");
  return review.id;
};
const resolve = (who: Who, reviewId: string, decision: "attach" | "reject") => agentStudents(who, `/duplicate-review/${reviewId}/${decision}`, "POST");

const removeCountry = async () => {
  // Another test running at the same time may have picked this state. Wait until it has cleaned up.
  for (let attempt = 1; ; attempt += 1) {
    try {
      await inOrg(orgA, async (tx) => {
        await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.delete({ where: { id: countryId } });
      });
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40) throw error;
      await new Promise((done) => setTimeout(done, 500));
    }
  }
};

after(async () => {
  await new Promise<void>((done, reject) => server.close((error) => error ? reject(error) : done()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["auditLog", "agentStudentDuplicateReview", "agentStudentImportRow", "agentStudentImportBatch", "payment", "student", "agent", "fieldBinding", "lookupValue", "branch", "userPermission", "refreshToken", "user"])
        await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  if (countryId) await removeCountry();
  await client.$disconnect();
  await prisma.$disconnect();
});

test("Agent Student access for Admin, Admission and everyone else", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `agent-access-${organizationId}`, workspaceType: "SAAS" } });
      const members = Object.entries(users).filter(([, member]) => member.organizationId === organizationId);
      for (const [name, member] of members) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      const admin = members.find(([, member]) => member.role === "CRM_ORGANIZATION_ADMIN")![1];
      // The employee permission editor stores the same rows. ALLOW resolves to the widest scope, ALL.
      await tx.userPermission.createMany({ data: members.flatMap(([, member]) => member.permissions.map((permissionId) => ({ organizationId, userId: member.id, permissionId, effect: "ALLOW", grantedBy: admin.id }))) });
      if (organizationId === orgA) {
        const country = await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } });
        countryId = country.id;
        stateId = (await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZZ" } })).id;
        await tx.lookupValue.createMany({ data: [
          { id: statuses.second, organizationId, category: "student_status", code: "SECOND", label: "Second", sortOrder: 2 },
          { id: statuses.first, organizationId, category: "student_status", code: "FIRST", label: "First", sortOrder: 1 },
          { id: statuses.inactive, organizationId, category: "student_status", code: "OLD", label: "Old", isActive: false },
          { id: statuses.otherCategory, organizationId, category: "other_status", code: "X", label: "X" },
        ] });
        await tx.fieldBinding.create({ data: { organizationId, fieldKey: "student.status", category: "student_status" } });
      }
      await tx.branch.create({ data: { id: branches[organizationId], organizationId, stateId, branchName: "Test", branchCode: `T-${organizationId.slice(0, 6)}`, branchNumber: 1 } });
      await tx.agent.create({ data: { id: agents[organizationId], organizationId, name: `Agent ${organizationId}`, company: "Co", handledBy: "Source" } });
    });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;

  const created = {} as Record<"byAdmin" | "byManager" | "ofOther", string>;

  await t.test("form options come from the bound status category and stay inside the organization", async () => {
    for (const who of ["admin", "manager", "staff"] as const) {
      const data = await dataOf(await referenceData(who));
      assert.deepEqual(data.studentStatuses, [{ id: statuses.first, code: "FIRST", label: "First" }, { id: statuses.second, code: "SECOND", label: "Second" }], who);
      assert.deepEqual(data.agents.map(({ id }: { id: string }) => id), [agents[orgA]], who);
      assert.deepEqual(
        data.admissionEmployees.map(({ id }: { id: string }) => id).sort(),
        (who === "staff" ? [users.staff.id] : [users.manager.id, users.staff.id, users.other.id]).sort(),
        `${who} assignees`,
      );
    }
    const foreign = await dataOf(await referenceData("foreignAdmin"));
    assert.deepEqual(foreign.studentStatuses, []);
    assert.deepEqual(foreign.agents.map(({ id }: { id: string }) => id), [agents[orgB]]);
    assert.deepEqual(foreign.branches.map(({ id }: { id: string }) => id), [branches[orgB]]);
    for (const who of outsiders) assert.equal((await referenceData(who)).status, 403, who);
  });

  await t.test("Admin and agents:manage holders add students; nobody else can", async () => {
    created.byAdmin = (await dataOf(await agentStudents("admin", "", "POST", studentBody(orgA, { assignedEmployeeId: users.staff.id })), 201)).studentId;
    created.byManager = (await dataOf(await agentStudents("manager", "", "POST", studentBody(orgA)), 201)).studentId;
    created.ofOther = (await dataOf(await agentStudents("manager", "", "POST", studentBody(orgA, { assignedEmployeeId: users.other.id })), 201)).studentId;
    assert.equal((await studentRow(created.byAdmin)).agentAdmissionAssigneeId, users.staff.id);
    assert.equal((await studentRow(created.byManager)).agentAdmissionAssigneeId, users.manager.id);
    // An admin is not an Admission employee, so one must be chosen.
    assert.equal((await agentStudents("admin", "", "POST", studentBody(orgA))).status, 400);
    for (const assignedEmployeeId of [users.admin.id, users.counsellor.id, users.foreignStaff.id])
      assert.equal((await agentStudents("admin", "", "POST", studentBody(orgA, { assignedEmployeeId }))).status, 400);
    for (const extra of [{ agentId: agents[orgB] }, { branchId: branches[orgB] }])
      assert.equal((await agentStudents("admin", "", "POST", studentBody(orgA, { assignedEmployeeId: users.staff.id, ...extra }))).status, 400);
    for (const who of ["staff", ...outsiders] as const)
      assert.equal((await agentStudents(who, "", "POST", studentBody(orgA, { assignedEmployeeId: users.staff.id }))).status, 403, who);
  });

  await t.test("lists show everything to managers and only assigned students to other Admission staff", async () => {
    const all = Object.values(created).sort();
    assert.deepEqual(await idsOf("admin"), all);
    assert.deepEqual(await idsOf("manager"), all);
    assert.deepEqual(await idsOf("staff"), [created.byAdmin]);
    assert.deepEqual(await idsOf("staff", "?search=Asha"), [created.byAdmin]);
    assert.deepEqual(await idsOf("other"), [created.ofOther]);
    for (const who of foreigners) assert.deepEqual(await idsOf(who), [], who);
    for (const who of outsiders) assert.equal((await agentStudents(who)).status, 403, who);
  });

  await t.test("CSV import: Admin picks an assignee, staff import only to themselves", async () => {
    assert.equal((await csv("admin", [newPhone()])).status, 400, "an admin must choose an assignee");
    assert.equal((await csv("admin", [newPhone()], users.foreignStaff.id)).status, 400);
    assert.equal((await dataOf(await csv("admin", [newPhone()], users.other.id), 201)).imported, 1);
    assert.equal((await dataOf(await csv("manager", [newPhone()], users.other.id), 201)).imported, 1);
    assert.equal((await csv("staff", [newPhone()], users.other.id)).status, 403);
    const before = await idsOf("staff");
    assert.equal((await dataOf(await csv("staff", [newPhone()]), 201)).imported, 1);
    const added = (await idsOf("staff")).filter((id) => !before.includes(id));
    assert.equal(added.length, 1);
    assert.equal((await studentRow(added[0]!)).agentAdmissionAssigneeId, users.staff.id);
    for (const who of outsiders) assert.equal((await csv(who, [newPhone()], users.staff.id)).status, 403, who);
    // Another organization's agent is refused.
    assert.equal((await csv("foreignAdmin", [newPhone()], users.foreignStaff.id, orgA)).status, 400);
  });

  await t.test("import batches are limited to the uploader's own, and to the organization", async () => {
    const uploaders = async (who: Who) => [...new Set(((await dataOf(await agentStudents(who, "/import/batches"))) as Array<{ uploadedById: string }>).map(({ uploadedById }) => uploadedById))].sort();
    const everyone = [users.admin.id, users.manager.id, users.staff.id].sort();
    assert.deepEqual(await uploaders("admin"), everyone);
    assert.deepEqual(await uploaders("manager"), everyone);
    assert.deepEqual(await uploaders("staff"), [users.staff.id]);
    assert.deepEqual(await uploaders("other"), []);
    for (const who of foreigners) assert.deepEqual(await uploaders(who), [], who);
    for (const who of outsiders) assert.equal((await agentStudents(who, "/import/batches")).status, 403, who);

    const batch = await inOrg(orgA, (tx) => tx.agentStudentImportBatch.findFirst({ where: { uploadedById: users.staff.id } })) as { id: string };
    assert.equal((await agentStudents("admin", `/import/batches/${batch.id}`)).status, 200);
    assert.equal((await agentStudents("foreignAdmin", `/import/batches/${batch.id}`)).status, 404);
    const readAs = (who: Who, permissionScope?: string) => runWithTenant(users[who].organizationId, () => getAgentStudentImportBatch({ organizationId: users[who].organizationId, batchId: batch.id, userId: users[who].id, role: users[who].role, permissionScope }));
    assert.equal((await readAs("staff", "NONE")).id, batch.id);
    await assert.rejects(readAs("other", "NONE"), { status: 404 });
    await assert.rejects(readAs("foreignManager", "ALL"), { status: 404 });
  });

  await t.test("status updates: Admin and managers for all, staff only for assigned students", async () => {
    const update = (who: Who, id: string, statusId: string) => agentStudents(who, `/${id}`, "PATCH", { statusId, remarks: `by ${who}` });
    assert.equal((await update("admin", created.byAdmin, statuses.first)).status, 409, "the registration payment is not verified");
    for (const id of Object.values(created)) await verifyPayment(id);
    assert.equal((await dataOf(await update("admin", created.byAdmin, statuses.first))).statusId, statuses.first);
    assert.equal((await dataOf(await update("staff", created.byAdmin, statuses.second))).statusId, statuses.second);
    assert.equal((await dataOf(await update("manager", created.ofOther, statuses.first))).statusId, statuses.first);
    for (const id of [statuses.inactive, statuses.otherCategory, randomUUID()])
      assert.equal((await update("admin", created.byAdmin, id)).status, 422);
    for (const who of ["staff", ...foreigners] as const)
      assert.equal((await update(who, created.ofOther, statuses.second)).status, 404, who);
    for (const who of outsiders) assert.equal((await update(who, created.ofOther, statuses.second)).status, 403, who);
    const untouched = await studentRow(created.ofOther);
    assert.deepEqual([untouched.statusId, untouched.agentAdmissionRemarks], [statuses.first, "by manager"]);
  });

  await t.test("reassignment needs Admin or agents:manage", async () => {
    const reassign = (who: Who, id: string, assigneeId: string) => agentStudents(who, `/${id}/reassign`, "POST", { assigneeId, reason: "Test" });
    // Staff cannot hand over their own student or take someone else's.
    assert.equal((await reassign("staff", created.byAdmin, users.other.id)).status, 403);
    assert.equal((await reassign("staff", created.ofOther, users.staff.id)).status, 403);
    for (const who of outsiders) assert.equal((await reassign(who, created.byAdmin, users.other.id)).status, 403, who);
    for (const who of ["foreignAdmin", "foreignManager"] as const) assert.equal((await reassign(who, created.byAdmin, users[who].id)).status, 404, who);
    assert.equal((await reassign("foreignStaff", created.byAdmin, users.foreignStaff.id)).status, 403);
    assert.equal((await reassign("admin", created.byAdmin, users.foreignStaff.id)).status, 400);
    assert.equal((await studentRow(created.byAdmin)).agentAdmissionAssigneeId, users.staff.id);
    assert.equal((await reassign("admin", created.byAdmin, users.other.id)).status, 200);
    assert.equal((await agentStudents("staff", `/${created.byAdmin}`, "PATCH", { statusId: statuses.first })).status, 404, "access ends with the assignment");
    assert.equal((await reassign("manager", created.byAdmin, users.staff.id)).status, 200);
    const audit = await inOrg(orgA, (tx) => tx.auditLog.findMany({ where: { action: "admission.agent_student_reassigned", recordId: created.byAdmin } })) as Array<{ actorUserId: string }>;
    assert.deepEqual(audit.map(({ actorUserId }) => actorUserId).sort(), [users.admin.id, users.manager.id].sort());
  });

  await t.test("staff see only reviews from their own uploads, and outsiders resolve nothing", async () => {
    const matched = await addStudentRow();
    const staffId = await reviewFor("staff", matched);
    const otherId = await reviewFor("other", await addStudentRow());
    const reviewIds = (who: Who) => idsOf(who, "/duplicate-review?pageSize=100");
    assert.deepEqual(await reviewIds("staff"), [staffId]);
    assert.deepEqual(await reviewIds("other"), [otherId]);
    for (const who of ["admin", "manager"] as const) assert.deepEqual(await reviewIds(who), [staffId, otherId].sort(), who);
    for (const who of foreigners) assert.deepEqual(await reviewIds(who), [], who);
    for (const decision of ["attach", "reject"] as const) {
      assert.equal((await resolve("staff", otherId, decision)).status, 404, decision);
      for (const who of foreigners) assert.equal((await resolve(who, staffId, decision)).status, 404, `${who} ${decision}`);
      for (const who of outsiders) assert.equal((await resolve(who, staffId, decision)).status, 403, `${who} ${decision}`);
    }
    assert.equal((await studentRow(matched.id)).agentId, null, "refused attempts change nothing");
  });

  await t.test("a review does not reveal contact details of a record the uploader does not own", async () => {
    const matched = await addStudentRow();
    const leadPhone = newPhone();
    const leadId = randomUUID();
    await inOrg(orgA, (tx) => tx.lead.create({ data: { id: leadId, organizationId: orgA, ownerId: users.counsellor.id, name: "Private lead", phone: leadPhone, normalizedPhone: leadPhone, email: `${leadId}@private.invalid` } }));
    try {
      const reviewId = await reviewFor("staff", matched);
      assert.equal((await dataOf(await csv("staff", [leadPhone]), 201)).review, 1);
      const seen = (await dataOf(await agentStudents("staff", "/duplicate-review?pageSize=100"))) as Array<Record<string, any>>;
      assert.deepEqual(seen.find(({ id }) => id === reviewId)!.matchedStudent, { id: matched.id, fullName: matched.fullName, registrationId: matched.id });
      assert.deepEqual(seen.find(({ matchedLeadId }) => matchedLeadId === leadId)!.matchedLead, { id: leadId, name: "Private lead" });
      assert.equal(JSON.stringify(seen).includes("private.invalid"), false);
      const full = (await dataOf(await agentStudents("admin", "/duplicate-review?pageSize=100"))) as Array<Record<string, any>>;
      assert.equal(full.find(({ id }) => id === reviewId)!.matchedStudent.email, matched.email);
    } finally {
      await inOrg(orgA, async (tx) => {
        await tx.agentStudentDuplicateReview.deleteMany({ where: { matchedLeadId: leadId } });
        await tx.lead.delete({ where: { id: leadId } });
      });
    }
  });

  await t.test("staff resolve only duplicates of students already assigned to them", async () => {
    const cancelled = { agentId: agents[orgA], agentAssignmentCancelledAt: new Date() };
    const listed = async (id: string) => ((await dataOf(await agentStudents("staff", "/duplicate-review?pageSize=100"))) as Array<{ id: string; canResolve: boolean }>).find((review) => review.id === id);
    const mine = () => addStudentRow({ ...cancelled, agentAdmissionAssigneeId: users.staff.id });
    const mineToAttach = await mine();
    const attachId = await reviewFor("staff", mineToAttach);
    assert.equal((await listed(attachId))!.canResolve, true);
    assert.equal((await resolve("staff", attachId, "attach")).status, 200);
    const attached = await studentRow(mineToAttach.id);
    assert.deepEqual([attached.agentId, attached.agentAdmissionAssigneeId, attached.email], [agents[orgA], users.staff.id, mineToAttach.email]);
    assert.equal((await resolve("staff", await reviewFor("staff", await mine()), "reject")).status, 200);

    // Unassigned students (such as a counsellor's) and another employee's students wait for a manager.
    for (const [label, data] of [["unassigned", {}], ["another employee's", { ...cancelled, agentAdmissionAssigneeId: users.other.id }]] as const) {
      const matched = await addStudentRow(data);
      const before = await studentRow(matched.id);
      const reviewId = await reviewFor("staff", matched);
      for (const decision of ["attach", "reject"] as const) {
        const response = await resolve("staff", reviewId, decision);
        assert.equal(response.status, 403, `${label} ${decision}`);
        assert.match(((await response.json()) as { message: string }).message, /stays pending for your organization admin/);
      }
      assert.deepEqual(await studentRow(matched.id), before, `${label} is unchanged`);
      assert.equal((await listed(reviewId))!.canResolve, false, label);
      const forManager = (await dataOf(await agentStudents("manager", "/duplicate-review?pageSize=100"))) as Array<{ id: string; canResolve: boolean }>;
      assert.equal(forManager.find(({ id }) => id === reviewId)!.canResolve, true, label);
      assert.equal((await resolve("manager", reviewId, "attach")).status, 200, label);
    }
  });

  await t.test("a row that also matches someone else's record waits for a manager", async () => {
    const phone = newPhone();
    const mine = await addStudentRow({ phone, agentId: agents[orgA], agentAdmissionAssigneeId: users.staff.id, agentAssignmentCancelledAt: new Date() });
    const unassigned = await addStudentRow({ phone });
    const reviewId = await reviewFor("staff", { id: mine.id, phone });
    for (const decision of ["attach", "reject"] as const) assert.equal((await resolve("staff", reviewId, decision)).status, 403, decision);
    const pending = await inOrg(orgA, (tx) => tx.agentStudentDuplicateReview.count({ where: { status: "PENDING", matchedStudentId: { in: [mine.id, unassigned.id] } } }));
    assert.equal(pending, 2);
    assert.equal((await resolve("admin", reviewId, "reject")).status, 200);
  });

  await t.test("Admin resolves duplicates from any upload", async () => {
    const attachable = await addStudentRow();
    assert.equal((await resolve("admin", await reviewFor("admin", attachable), "attach")).status, 200);
    assert.equal((await studentRow(attachable.id)).agentAdmissionAssigneeId, users.staff.id);
    assert.equal((await resolve("admin", await reviewFor("other", await addStudentRow()), "reject")).status, 200);
  });

  await t.test("every other area stays closed to Admission accounts, even with agents:manage", async () => {
    const root = "/api/organization/admissions";
    for (const who of ["staff", "manager"] as const)
      for (const [method, path] of [
        ["GET", "/api/crm/leads"], ["GET", "/api/organization/students"], ["GET", "/api/organization/payments"],
        ["GET", "/api/organization/lookups"], ["GET", "/api/organization/lookups/field-bindings"], ["GET", "/api/organization/colleges"], ["GET", "/api/organization/employees"],
        ["GET", `${root}/agents`], ["POST", `${root}/agents`], ["PATCH", `${root}/agents/${agents[orgA]}`], ["PATCH", `${root}/agents/${agents[orgA]}/status`], ["GET", `${root}/agents/${agents[orgA]}/students`],
        ["GET", `${root}/agent-students/assignees`], ["GET", `${root}/agent-students/${created.byAdmin}`], ["GET", `${root}/agent-students/import/batches/any`],
      ] as const) {
        const response = await request(who, path, method, method === "GET" ? undefined : {});
        assert.equal(response.status, 403, `${who} ${method} ${path}`);
        assert.match(await response.text(), /only assigned admission work/, `${who} ${method} ${path}`);
      }
  });
});

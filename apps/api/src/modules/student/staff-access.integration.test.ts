import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { prisma }, { errorHandler }, { studentStaffRouter }, { paymentsRouter }, { authRouter }, { listCounsellorsMissingStudentAccess }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("../../lib/errors.js"),
  import("./staff-routes.js"),
  import("../payments/routes.js"),
  import("../auth/routes.js"),
  import("./counsellor-access.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

const orgA = randomUUID();
const orgB = randomUUID();
const user = (organizationId: string, role: string, permissions: string[] = []) => ({ id: randomUUID(), organizationId, role, permissions });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  reader: user(orgA, "COUNSELLOR", ["students:read"]),
  writer: user(orgA, "COUNSELLOR", ["students:read", "students:write"]),
  none: user(orgA, "COUNSELLOR"),
  paymentsOnly: user(orgA, "COUNSELLOR", ["payments:verify"]),
  mfaOnly: user(orgA, "COUNSELLOR", ["security:mfa"]),
  accounts: user(orgA, "ACCOUNTS", ["students:read", "students:write"]),
  leadManager: user(orgA, "SALES_REPRESENTATIVE", ["students:read", "students:write"]),
  leadManagerReader: user(orgA, "SALES_REPRESENTATIVE", ["students:read"]),
  leadManagerWithoutGrant: user(orgA, "SALES_REPRESENTATIVE"),
  otherRole: user(orgA, "SALES_REPRESENTATIVE", ["students:read", "students:write"]),
  foreignLeadManager: user(orgB, "SALES_REPRESENTATIVE", ["students:read", "students:write"]),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
  foreignCounsellor: user(orgB, "COUNSELLOR", ["students:read", "students:write"]),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
/** Each of these counsellors is assigned exactly one student. */
const students = { reader: randomUUID(), writer: randomUUID(), none: randomUUID() };
let countryId = "";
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
app.use("/api/auth", authRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/payments", paymentsRouter);
app.use(errorHandler);
const server = app.listen(0);

const request = (who: Who, path: string, method = "GET", body?: unknown) => fetch(`${baseUrl}${path}`, {
  method,
  headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, "Content-Type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
const studentsApi = (who: Who, path = "", method = "GET", body?: unknown) => request(who, `/api/organization/students${path}`, method, body);
const listedIds = async (who: Who, query = "") => {
  const response = await studentsApi(who, query);
  assert.equal(response.status, 200, await response.clone().text());
  return ((await response.json()) as { data: Array<{ id: string }> }).data.map(({ id }) => id).sort();
};
const errorOf = async (response: Response) => ({ status: response.status, message: ((await response.json()) as { message: string }).message });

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
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
};

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["auditLog", "student", "lead", "branch", "userPermission", "refreshToken", "user", "customRole"])
        await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  if (countryId) await removeCountry();
  await client.$disconnect();
  await prisma.$disconnect();
});

test("counsellor student access follows permissions and lead assignment", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `staff-access-${organizationId}`, workspaceType: "SAAS" } });
      const members = Object.entries(users).filter(([, member]) => member.organizationId === organizationId);
      const leadManagerRole = await tx.customRole.create({ data: { organizationId, name: "Lead Manager", code: "lead_manager" } });
      for (const [name, member] of members) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false, ...(/leadManager/i.test(name) ? { customRoleId: leadManagerRole.id } : {}) } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      const admin = members.find(([, member]) => member.role === "CRM_ORGANIZATION_ADMIN")![1];
      // The employee permission editor stores the same rows. ALLOW resolves to the widest scope, ALL.
      await tx.userPermission.createMany({ data: members.flatMap(([, member]) => member.permissions.map((permissionId) => ({ organizationId, userId: member.id, permissionId, effect: "ALLOW", grantedBy: admin.id }))) });
    });
  await inOrg(orgA, async (tx) => {
    const country = await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } });
    countryId = country.id;
    const state = await tx.state.create({ data: { countryId, name: "Test", stateCode: "ZZ" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `T-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    for (const [index, who] of (["reader", "writer", "none"] as const).entries()) {
      const phone = `900000001${index}`;
      const leadId = randomUUID();
      await tx.lead.create({ data: { id: leadId, organizationId: orgA, ownerId: users[who].id, assignedToId: users[who].id, name: who, phone, branchId, stateId: state.id } });
      await tx.student.create({ data: { id: students[who], organizationId: orgA, leadId, branchId, stateId: state.id, fullName: `Student of ${who}`, phone, registrationNo: students[who], registrationId: students[who] } });
    }
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;

  await t.test("the read-only report lists exactly the counsellors who lack a student permission", async () => {
    const report = await listCounsellorsMissingStudentAccess(orgA);
    assert.equal(report.checked, 5);
    assert.deepEqual(report.missingAccess.map(({ name, missing }) => ({ name, missing })), [
      { name: "mfaOnly", missing: ["students:read", "students:write"] },
      { name: "none", missing: ["students:read", "students:write"] },
      { name: "paymentsOnly", missing: ["students:read", "students:write"] },
      { name: "reader", missing: ["students:write"] },
    ]);
    assert.deepEqual(await listCounsellorsMissingStudentAccess(orgB), { checked: 1, missingAccess: [] });
  });

  await t.test("a permitted counsellor sees only assigned students", async () => {
    for (const who of ["reader", "writer"] as const) {
      assert.deepEqual(await listedIds(who), [students[who]]);
      assert.deepEqual(await listedIds(who, "?search=Student"), [students[who]]);
      assert.equal((await studentsApi(who, `/${students[who]}`)).status, 200);
      assert.equal((await studentsApi(who, `/${students.none}`)).status, 404);
    }
  });

  await t.test("a counsellor without permission gets 403, even for their assigned student", async () => {
    const own = `/${students.none}`;
    for (const who of ["none", "paymentsOnly", "mfaOnly"] as const) {
      for (const path of ["", own, `${own}/documents/any/file`])
        assert.equal((await studentsApi(who, path)).status, 403, `${who} GET ${path}`);
      assert.equal((await studentsApi(who, `${own}/cancel-registration`, "POST", { reason: "Test" })).status, 403, who);
      assert.equal((await studentsApi(who, `${own}/documents/any/review`, "PATCH", { decision: "VERIFIED" })).status, 403, who);
      assert.equal((await studentsApi(who, `${own}/admission-letter`, "POST")).status, 403, who);
    }
  });

  await t.test("changes need students:write as well as the assignment", async () => {
    const review = { decision: "VERIFIED" };
    const ownByReader = `/${students.reader}`;
    assert.equal((await studentsApi("reader", `${ownByReader}/cancel-registration`, "POST", { reason: "Test" })).status, 403);
    assert.equal((await studentsApi("reader", `${ownByReader}/documents/any/review`, "PATCH", review)).status, 403);
    assert.equal((await studentsApi("reader", `${ownByReader}/admission-letter`, "POST")).status, 403);
    // The writer passes the permission check. Only the unassigned student is hidden.
    assert.deepEqual(await errorOf(await studentsApi("writer", `/${students.writer}/documents/any/review`, "PATCH", review)), { status: 404, message: "Document not found." });
    assert.deepEqual(await errorOf(await studentsApi("writer", `${ownByReader}/documents/any/review`, "PATCH", review)), { status: 404, message: "Student not found." });
    assert.equal((await studentsApi("writer", `${ownByReader}/cancel-registration`, "POST", { reason: "Test" })).status, 404);
  });

  await t.test("admins keep full access without any grant, and other roles stay denied", async () => {
    assert.deepEqual(await listedIds("admin"), Object.values(students).sort());
    assert.equal((await studentsApi("admin", `/${students.none}`)).status, 200);
    assert.equal((await studentsApi("admin", "/countries")).status, 200);
    assert.equal((await studentsApi("admin", `/${students.none}/cancel-registration`, "POST", {})).status, 400, "reaches validation");
    assert.equal((await studentsApi("accounts")).status, 403);
  });

  await t.test("a Lead Manager views every student with students:read and changes them only with students:write", async () => {
    const path = `/${students.none}`;
    const review = { decision: "VERIFIED" };
    for (const who of ["leadManager", "leadManagerReader"] as const) {
      assert.deepEqual(await listedIds(who), Object.values(students).sort());
      assert.equal((await studentsApi(who, path)).status, 200);
      assert.equal((await studentsApi(who, `${path}/documents/any/file`)).status, 404, "passes the access check");
      // These stay with the admin and the assigned counsellor, whatever the grant.
      assert.equal((await studentsApi(who, `${path}/restore-registration`, "POST")).status, 403);
      assert.equal((await studentsApi(who, `${path}/payment-links`, "POST", { amount: 100 })).status, 403);
      assert.equal((await studentsApi(who, "/countries")).status, 403);
    }
    assert.equal((await studentsApi("leadManagerReader", `${path}/cancel-registration`, "POST", { reason: "Test" })).status, 403);
    assert.equal((await studentsApi("leadManagerReader", `${path}/documents/any/review`, "PATCH", review)).status, 403);
    assert.equal((await studentsApi("leadManagerReader", `${path}/admission-letter`, "POST")).status, 403);

    assert.deepEqual(await errorOf(await studentsApi("leadManager", `${path}/documents/any/review`, "PATCH", review)), { status: 404, message: "Document not found." });
    assert.notEqual((await studentsApi("leadManager", `${path}/admission-letter`, "POST")).status, 403, "reaches the upload check");
    assert.equal((await studentsApi("leadManager", `${path}/cancel-registration`, "POST", { reason: "Test" })).status, 200);

    for (const who of ["leadManagerWithoutGrant", "otherRole"] as const)
      for (const target of ["", path]) assert.equal((await studentsApi(who, target)).status, 403, `${who} ${target}`);
    assert.equal((await studentsApi("otherRole", `${path}/cancel-registration`, "POST", { reason: "Test" })).status, 403);
    assert.equal((await studentsApi("foreignLeadManager", `${path}/cancel-registration`, "POST", { reason: "Test" })).status, 404);
  });

  await t.test("another organization sees none of these students", async () => {
    for (const who of ["foreignAdmin", "foreignCounsellor", "foreignLeadManager"] as const) {
      assert.deepEqual(await listedIds(who), []);
      assert.equal((await studentsApi(who, `/${students.reader}`)).status, 404);
    }
  });

  await t.test("payments:verify alone loads everything the Payments page requests", async () => {
    const list = await request("paymentsOnly", "/api/organization/payments");
    assert.equal(list.status, 200);
    assert.equal(((await list.json()) as { data: { canDecide: boolean } }).data.canDecide, true);
    assert.equal((await request("paymentsOnly", "/api/organization/payments/counts")).status, 200);
    assert.equal((await request("paymentsOnly", "/api/auth/mfa")).status, 403);
  });

  await t.test("security:mfa alone loads MFA; sessions are refused without ending the session", async () => {
    assert.equal((await request("mfaOnly", "/api/auth/mfa")).status, 200);
    // 403, not 401: the web client signs users out only after a 401.
    assert.equal((await request("mfaOnly", "/api/auth/sessions")).status, 403);
    const me = await request("mfaOnly", "/api/auth/me");
    assert.deepEqual(((await me.json()) as { permissions: Record<string, string> }).permissions, { "security:mfa": "ALL" });
    assert.equal((await request("mfaOnly", "/api/organization/payments")).status, 403);
  });
});

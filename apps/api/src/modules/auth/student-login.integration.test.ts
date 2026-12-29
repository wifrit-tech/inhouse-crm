import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken, tokenHash }, { prisma }, { authRouter }, service, { getLead, listLeads }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("./routes.js"),
  import("./service.js"),
  import("../leads/service.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const orgA = randomUUID();
const orgB = randomUUID();
const user = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  counsellor: user(orgA, "COUNSELLOR"),
  otherCounsellor: user(orgA, "COUNSELLOR"),
  accounts: user(orgA, "ACCOUNTS"),
  admission: user(orgA, "ADMISSION"),
  student: user(orgA, "STUDENT"),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
const leadId = randomUUID();
const studentId = randomUUID();
const password = "Temporary#Pass1";
let countryId = "";

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

// The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL.
const present = (row: any) => {
  if (row?.organization?.workspaceType) row.organization.workspaceType = "INTERNAL";
  return row;
};
const originalTransaction = (prisma as any).$transaction;
(prisma as any).$transaction = async (run: any, options: any) => typeof run !== "function"
  ? (await originalTransaction.call(prisma, run, options)).map(present)
  : originalTransaction.call(prisma, (tx: any) => run(new Proxy(tx, {
      get: (target, key) => key !== "lead" && key !== "user" ? target[key] : new Proxy(target[key], {
        get: (model, method) => method !== "findFirst" ? model[method] : async (args: any) => present(await model.findFirst(args)),
      }),
    })), options);

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/api/auth", authRouter);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const post = (who: Who, body: Record<string, unknown>) => fetch(`http://127.0.0.1:${address.port}/api/auth/set-password`, {
  method: "POST",
  headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, "Content-Type": "application/json" },
  body: JSON.stringify({ leadId, ...body }),
});
const saved = () => inOrg<any>(orgA, (tx) => tx.studentTemporaryPassword.findUnique({ where: { userId: users.student.id } }));
const accesses = () => inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, action: "auth.student_password_accessed" }, orderBy: { createdAt: "asc" } }));
const loginStatus = async () => (await getLead({ organizationId: orgA, userId: users.counsellor.id, workspaceType: "INTERNAL", scope: "ALL" }, leadId)).studentProfiles[0]!.loginStatus;

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      await tx.authToken.deleteMany({ where: { user: where } });
      for (const model of ["auditLog", "student", "lead", "branch", "refreshToken", "user"])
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

test("student temporary password", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `login-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE" } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
    });
  await inOrg(orgA, async (tx) => {
    countryId = (await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } })).id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZY" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `S-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    const place = { branchId, stateId: state.id };
    await tx.lead.create({ data: { id: leadId, organizationId: orgA, ownerId: users.counsellor.id, assignedToId: users.counsellor.id, name: "Student", phone: "919800000001", email: `${users.student.id}@test.invalid`, ...place } });
    await tx.student.create({ data: { id: studentId, organizationId: orgA, userId: users.student.id, leadId, ...place, fullName: "Student", phone: "919800000001", registrationNo: studentId, registrationId: studentId } });
  });

  await t.test("a weak password is refused and only the assigned counsellor can set one", async () => {
    assert.equal(await loginStatus(), "NOT_SET");
    for (const weak of ["short", "alllowercase123#", "NoSpecialChar123"])
      assert.equal((await post("counsellor", { password: weak })).status, 400, weak);
    for (const who of ["admin", "otherCounsellor", "accounts", "admission", "student"] as const)
      assert.equal((await post(who, { password })).status, 403, who);
    assert.equal((await post("foreignAdmin", { password })).status, 404);
    assert.equal(await saved(), null);
    assert.equal((await post("counsellor", { share: "VIEW" })).status, 409);
    const response = await post("counsellor", { password });
    assert.equal(response.status, 200);
    assert.equal((await response.text()).includes(password), false);
    const row = await saved();
    assert.equal(row.passwordCipher.includes(password), false);
    assert.equal(await loginStatus(), "TEMPORARY");
  });

  await t.test("the counsellor and admin get the same password, uncached and audited; others are denied", async () => {
    const before = await saved();
    for (const [who, share] of [["counsellor", "VIEW"], ["counsellor", "WHATSAPP"], ["admin", "COPY"]] as const) {
      const response = await post(who, { share });
      assert.equal(response.status, 200, who);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const body = await response.json() as { password: string; message: string };
      assert.equal(body.password, password);
      assert.ok(body.message.includes(password));
    }
    for (const who of ["otherCounsellor", "accounts", "admission", "student"] as const)
      assert.equal((await post(who, { share: "VIEW" })).status, 403, who);
    assert.equal((await post("foreignAdmin", { share: "VIEW" })).status, 404);
    for (const body of [{ share: "SMS" }, { share: "VIEW", password }, {}])
      assert.equal((await post("counsellor", body)).status, 400, JSON.stringify(body));
    assert.deepEqual(await saved(), before);
    const logs = await accesses();
    assert.deepEqual(logs.map((log) => [log.actorUserId, log.metadata.channel]), [[users.counsellor.id, "VIEW"], [users.counsellor.id, "WHATSAPP"], [users.admin.id, "COPY"]]);
    assert.equal(JSON.stringify(logs).includes(password), false);
  });

  await t.test("lead list and detail never carry the password", async () => {
    const actor = { organizationId: orgA, userId: users.counsellor.id, workspaceType: "INTERNAL", scope: "ALL" } as const;
    const row = await saved();
    for (const result of [await getLead(actor, leadId), await listLeads(actor, { page: 1, limit: 20 } as never)]) {
      const text = JSON.stringify(result);
      assert.ok(text.includes(leadId));
      for (const secret of [password, row.passwordCipher, "passwordCipher", "passwordHash"]) assert.equal(text.includes(secret), false, secret);
    }
  });

  await t.test("an expired password or cancelled registration cannot be shared", async () => {
    const { expiresAt } = await saved();
    await inOrg(orgA, (tx) => tx.studentTemporaryPassword.update({ where: { userId: users.student.id }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    assert.equal(await loginStatus(), "EXPIRED");
    assert.equal((await post("counsellor", { share: "VIEW" })).status, 409);
    await inOrg(orgA, async (tx) => {
      await tx.studentTemporaryPassword.update({ where: { userId: users.student.id }, data: { expiresAt } });
      await tx.student.update({ where: { id: studentId }, data: { cancelledAt: new Date(), cancelledById: users.counsellor.id, cancelReason: "Test" } });
    });
    assert.equal(await loginStatus(), "CANCELLED");
    assert.equal((await post("counsellor", { share: "VIEW" })).status, 409);
    assert.equal((await post("counsellor", { password })).status, 404);
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: studentId }, data: { cancelledAt: null, cancelledById: null, cancelReason: null } }));
  });

  await t.test("the saved password is deleted when the student changes or resets their own", async () => {
    await service.changeOwnStudentPassword(users.student.id, orgA, password, "Students#Own1Pass", {});
    assert.equal(await saved(), null);
    assert.equal(await loginStatus(), "SET_BY_STUDENT");
    assert.equal((await post("admin", { share: "VIEW" })).status, 409);

    assert.equal((await post("counsellor", { password })).status, 200);
    assert.equal(await loginStatus(), "TEMPORARY");
    const raw = randomUUID() + randomUUID();
    await inOrg(orgA, (tx) => tx.authToken.create({ data: { userId: users.student.id, type: "PASSWORD_RESET", tokenHash: tokenHash(raw), expiresAt: new Date(Date.now() + 60_000) } }));
    // The local test login may not run the sign-in lookup function, so answer that one query here.
    const originalQueryRaw = (prisma as any).$queryRaw;
    (prisma as any).$queryRaw = async () => [{ organizationId: orgA }];
    try {
      await service.resetPassword(raw, "Students#Own2Pass");
      await assert.rejects(service.resetPassword(raw, "Students#Own3Pass"), "a reset link works once");

      // Asking for a reset saves only a hash and says the same thing whether or not the account exists.
      const forgot = async (email: string) => {
        const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/forgot-password`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
        assert.equal(response.headers.get("set-cookie"), null);
        return { status: response.status, body: await response.json() };
      };
      const known = await forgot(`${users.student.id}@test.invalid`);
      assert.deepEqual(known, { status: 202, body: { ok: true, message: "If the account exists, password reset instructions will be sent." } });
      const pending = await inOrg<any[]>(orgA, (tx) => tx.authToken.findMany({ where: { userId: users.student.id, type: "PASSWORD_RESET", usedAt: null } }));
      assert.equal(pending.length, 1, "a real reset was created");
      assert.deepEqual(await forgot("nobody@test.invalid"), known);
    } finally {
      (prisma as any).$queryRaw = originalQueryRaw;
    }
    assert.equal(await saved(), null);
    assert.equal(await loginStatus(), "SET_BY_STUDENT");
  });
});

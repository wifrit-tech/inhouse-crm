import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { prisma }, { crmLeadRouter }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("./crm-routes.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

const internal = randomUUID();
const saas = randomUUID();
const member = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
/** Both workspaces have an admin, a counsellor who may mark leads as lost, and an employee who may only update leads. */
const team = (organizationId: string) => ({
  admin: member(organizationId, "CRM_ORGANIZATION_ADMIN"),
  counsellor: member(organizationId, "COUNSELLOR"),
  updateOnly: member(organizationId, "SALES_REPRESENTATIVE"),
});
const teams = { INTERNAL: team(internal), SAAS: team(saas) };
type Member = ReturnType<typeof member>;
const members: Member[] = Object.values(teams).flatMap((item) => Object.values(item));
const tokens = new Map<string, string>();

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

// The database allows a single INTERNAL workspace, so a SAAS test workspace is presented as INTERNAL.
const presentedUsers = new Set(Object.values(teams.INTERNAL).map(({ id }) => id));
const originalTransaction = (prisma as any).$transaction;
(prisma as any).$transaction = (run: any, options: any) => typeof run !== "function"
  ? originalTransaction.call(prisma, run, options)
  : originalTransaction.call(prisma, (tx: any) => run(new Proxy(tx, {
      get: (object, key) => key !== "refreshToken" ? object[key] : new Proxy(object.refreshToken, {
        get: (model, method) => method !== "findFirst" ? model[method] : async (args: any) => {
          const row = await model.findFirst(args);
          if (row?.user?.organization?.workspaceType && presentedUsers.has(args.where.userId)) row.user.organization.workspaceType = "INTERNAL";
          return row;
        },
      }),
    })), options);

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/leads", crmLeadRouter);
const server = app.listen(0);

const call = async (who: Member, method: string, path: string, body: unknown) => {
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/leads${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who.id)!)}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: await response.json() as any };
};
/** Every lead is assigned to the counsellor, so only the permission decides. */
const newLead = async (workspace: keyof typeof teams) => {
  const { admin, counsellor } = teams[workspace];
  const id = randomUUID();
  const phone = `91${randomInt(7_000_000_000, 9_999_999_999)}`;
  await inOrg(admin.organizationId, (tx) => tx.lead.create({ data: { id, organizationId: admin.organizationId, ownerId: counsellor.id, assignedToId: counsellor.id, name: "Asha", phone, normalizedPhone: phone } }));
  return id;
};
const statusOf = (who: Member, id: string) => inOrg<any>(who.organizationId, async (tx) => (await tx.lead.findUnique({ where: { id }, select: { lifecycleStatus: true } })).lifecycleStatus);
const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

before(async () => {
  for (const organizationId of [internal, saas])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `lost-${organizationId}`, workspaceType: "SAAS" } });
      for (const user of members.filter((item) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: user.id, organizationId, email: `${user.id}@test.invalid`, name: user.role, role: user.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(user.id, accessToken({ userId: user.id, organizationId, role: user.role as never, sessionId: familyId }));
      }
      const grant = (role: string, scope: string, permissions: string[]) => permissions.map((permission) => ({ id: randomUUID(), organizationId, role, permission, scope }));
      await tx.roleGrant.createMany({ data: [
        ...grant("CRM_ORGANIZATION_ADMIN", "ALL", ["leads:read", "leads:update", "leads:mark-lost"]),
        ...grant("COUNSELLOR", "SELF", ["leads:read", "leads:update", "leads:mark-lost"]),
        ...grant("SALES_REPRESENTATIVE", "ALL", ["leads:read", "leads:update"]),
        ...grant("SALES_REPRESENTATIVE", "NONE", ["leads:mark-lost"]),
      ] });
    });
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  (prisma as any).$transaction = originalTransaction;
  for (const organizationId of [internal, saas])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      await tx.refreshToken.deleteMany({ where: { user: where } });
      for (const model of ["leadActivity", "auditLog", "leadFollowUp", "notification", "lead", "roleGrant", "user"]) await tx[model].deleteMany({ where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  await Promise.all([client.$disconnect(), prisma.$disconnect()]);
});

for (const workspace of ["INTERNAL", "SAAS"] as const) {
  const { admin, counsellor, updateOnly } = teams[workspace];
  const lost = { status: "LOST", lostReason: "Chose another college" };
  const decline = () => ({ type: "CALL", callOutcome: "LEAD_DECLINE", scheduledAt: tomorrow() });

  test(`${workspace}: leads:mark-lost allows marking a lead as lost`, async () => {
    for (const who of [admin, counsellor]) {
      const id = await newLead(workspace);
      const changed = await call(who, "PATCH", `/${id}`, lost);
      assert.equal(changed.status, 200, `${who.role} ${JSON.stringify(changed.json)}`);
      assert.equal(await statusOf(who, id), "LOST");
    }
    const id = await newLead(workspace);
    assert.equal((await call(admin, "PATCH", `/${id}`, { status: "LOST" })).status, 400, "a reason is required");
  });

  test(`${workspace}: a Lead Decline call result closes the lead`, async () => {
    for (const who of [admin, counsellor]) {
      const logged = await newLead(workspace);
      const call1 = await call(who, "POST", `/${logged}/follow-ups`, decline());
      assert.equal(call1.status, 201, `${who.role} ${JSON.stringify(call1.json)}`);
      assert.equal(await statusOf(who, logged), "LOST");

      const planned = await newLead(workspace);
      const followUp = await call(who, "POST", `/${planned}/follow-ups`, { type: "CALL", scheduledAt: tomorrow() });
      assert.equal(followUp.status, 201, JSON.stringify(followUp.json));
      const done = await call(who, "PATCH", `/${planned}/follow-ups/${followUp.json.data.id}`, { action: "COMPLETE", callOutcome: "LEAD_DECLINE" });
      assert.equal(done.status, 200, `${who.role} ${JSON.stringify(done.json)}`);
      assert.equal(await statusOf(who, planned), "LOST");
    }
  });

  test(`${workspace}: without leads:mark-lost all three ways are refused and nothing changes`, async () => {
    const id = await newLead(workspace);
    const followUp = await call(updateOnly, "POST", `/${id}/follow-ups`, { type: "CALL", scheduledAt: tomorrow() });
    assert.equal(followUp.status, 201, "other follow-ups still work");
    assert.equal((await call(updateOnly, "PATCH", `/${id}`, lost)).status, 403);
    assert.equal((await call(updateOnly, "POST", `/${id}/follow-ups`, decline())).status, 403);
    assert.equal((await call(updateOnly, "PATCH", `/${id}/follow-ups/${followUp.json.data.id}`, { action: "COMPLETE", callOutcome: "LEAD_DECLINE" })).status, 403);
    assert.equal(await statusOf(updateOnly, id), "NEW");
  });

  test(`${workspace}: a lead that is already lost can be edited`, async () => {
    const id = await newLead(workspace);
    assert.equal((await call(admin, "PATCH", `/${id}`, lost)).status, 200);
    const read = () => inOrg<any>(admin.organizationId, (tx) => tx.lead.findUnique({ where: { id }, select: { name: true, lifecycleStatus: true, lostReason: true, lostAt: true } }));
    const before = await read();

    // The form leaves out an unchanged status, so leads:update is enough for the other details.
    const renamed = await call(updateOnly, "PATCH", `/${id}`, { name: "Asha Rao" });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
    assert.deepEqual(await read(), { ...before, name: "Asha Rao" }, "still lost, with the same reason and date");

    const corrected = await call(admin, "PATCH", `/${id}`, { name: "Asha R", status: "LOST", lostReason: "Fees too high" });
    assert.equal(corrected.status, 200, JSON.stringify(corrected.json));
    assert.deepEqual(await read(), { ...before, name: "Asha R", lostReason: "Fees too high" }, "the date stays");
    assert.equal(await inOrg(admin.organizationId, (tx) => tx.leadActivity.count({ where: { leadId: id, type: "MARKED_LOST" } })), 1, "marked as lost only once");
    const audit = await inOrg<any>(admin.organizationId, (tx) => tx.auditLog.findFirst({ where: { recordId: id, action: "lead.updated" }, orderBy: { createdAt: "desc" } }));
    assert.equal(audit.metadata.before.lostReason, lost.lostReason);
    assert.equal(audit.metadata.after.lostReason, "Fees too high");

    assert.equal((await call(updateOnly, "PATCH", `/${id}`, { status: "LOST", lostReason: "Mine" })).status, 403, "changing the reason needs leads:mark-lost");
    assert.equal((await read()).lostReason, "Fees too high");
  });

  test(`${workspace}: a lead of another organization cannot be marked as lost`, async () => {
    const other = workspace === "INTERNAL" ? "SAAS" : "INTERNAL";
    const id = await newLead(other);
    assert.equal((await call(admin, "PATCH", `/${id}`, lost)).status, 404);
    assert.equal(await statusOf(teams[other].admin, id), "NEW");
  });
}

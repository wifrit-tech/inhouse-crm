import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { istDay, istInstant, reminderTimeError } from "@crm/shared";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { prisma }, { crmLeadRouter }, { sendDueReminders }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("./crm-routes.js"),
  import("./reminder-service.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

const internal = randomUUID();
const saas = randomUUID();
const member = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
/** Both workspaces have an admin, a counsellor, and an employee who may read leads but not update them. */
const team = (organizationId: string) => ({
  admin: member(organizationId, "CRM_ORGANIZATION_ADMIN"),
  counsellor: member(organizationId, "COUNSELLOR"),
  readOnly: member(organizationId, "SALES_REPRESENTATIVE"),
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

const call = async (who: Member, method: string, path: string, body?: unknown) => {
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/leads${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who.id)!)}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, json: await response.json() as any };
};
const newLead = async (workspace: keyof typeof teams, assigned = true) => {
  const { admin, counsellor } = teams[workspace];
  const id = randomUUID();
  const phone = `91${randomInt(7_000_000_000, 9_999_999_999)}`;
  await inOrg(admin.organizationId, (tx) => tx.lead.create({ data: { id, organizationId: admin.organizationId, ownerId: admin.id, assignedToId: assigned ? counsellor.id : admin.id, name: "Asha", phone, normalizedPhone: phone } }));
  return id;
};
const HOUR = 60 * 60_000;
/** A moment as the date and time typed in the form. */
const typed = (at: Date) => ({ date: istDay(at), time: new Date(at.getTime() + 5.5 * HOUR).toISOString().slice(11, 16) });
const inOneHour = () => typed(new Date(Date.now() + HOUR));
const notices = (organizationId: string, leadId: string) => inOrg<any[]>(organizationId, (tx) => tx.notification.findMany({ where: { organizationId, type: "lead.reminder", payload: { path: ["leadId"], equals: leadId } } }));

before(async () => {
  for (const organizationId of [internal, saas])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `reminder-${organizationId}`, workspaceType: "SAAS" } });
      for (const user of members.filter((item) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: user.id, organizationId, email: `${user.id}@test.invalid`, name: user.role, role: user.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(user.id, accessToken({ userId: user.id, organizationId, role: user.role as never, sessionId: familyId }));
      }
      const grant = (role: string, scope: string, permissions: string[]) => permissions.map((permission) => ({ id: randomUUID(), organizationId, role, permission, scope }));
      await tx.roleGrant.createMany({ data: [
        ...grant("CRM_ORGANIZATION_ADMIN", "ALL", ["leads:read", "leads:update"]),
        ...grant("COUNSELLOR", "SELF", ["leads:read", "leads:update"]),
        ...grant("SALES_REPRESENTATIVE", "ALL", ["leads:read"]),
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
      for (const model of ["leadReminder", "leadActivity", "auditLog", "leadFollowUp", "notification", "lead", "roleGrant", "user"]) await tx[model].deleteMany({ where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  await Promise.all([client.$disconnect(), prisma.$disconnect()]);
});

test("reminder times follow the clock in India, and the past is refused", () => {
  // 20:00 UTC on 29 December is 01:30 on 30 December in India.
  const now = new Date("2026-12-29T20:00:00Z");
  assert.equal(istDay(now), "2026-12-30");
  assert.equal(istInstant("2026-12-30", "01:31")?.toISOString(), "2026-12-29T20:01:00.000Z");
  for (const [day, time, field] of [
    ["2026-12-29", "23:59", "date"], ["2026-12-30", "01:29", "time"], ["2026-12-30", "01:30", "time"], ["2026-12-30", "", "time"],
    ["2026-12-30", "24:00", "time"], ["2027-02-29", "10:00", "date"], ["", "10:00", "date"],
  ] as const) assert.equal(reminderTimeError(day, time, now)?.field, field, `${day} ${time}`);
  for (const [day, time] of [["2026-12-30", "01:31"], ["2026-12-31", "00:00"], ["2028-02-29", "09:00"]] as const)
    assert.equal(reminderTimeError(day, time, now), null, `${day} ${time}`);
});

const { admin, counsellor, readOnly } = teams.INTERNAL;

test("a reminder is saved with its creator and shown on the lead", async () => {
  const id = await newLead("INTERNAL");
  const at = inOneHour();
  const saved = await call(counsellor, "POST", `/${id}/reminders`, { ...at, note: "  Ask about fees  " });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  assert.equal((await call(admin, "POST", `/${id}/reminders`, typed(new Date(Date.now() + 48 * HOUR)))).status, 201, "the note is optional");

  const { reminders } = (await call(admin, "GET", `/${id}`)).json.data;
  assert.deepEqual(reminders.map((item: any) => [item.createdBy.id, item.note, item.notifiedAt]), [[admin.id, null, null], [counsellor.id, "Ask about fees", null]]);
  assert.equal(reminders[1].remindAt, istInstant(at.date, at.time)!.toISOString());
  const audit = await inOrg<any[]>(internal, (tx) => tx.auditLog.findMany({ where: { recordId: id, action: "lead.reminder_created" } }));
  assert.equal(audit.length, 2);
  assert.ok(!JSON.stringify(audit).includes("Ask about fees"), "the note is not copied to the audit log");
});

test("a lost lead can have reminders too", async () => {
  const id = await newLead("INTERNAL");
  await inOrg(internal, (tx) => tx.lead.update({ where: { id }, data: { lifecycleStatus: "LOST" } }));
  assert.equal((await call(admin, "POST", `/${id}/reminders`, inOneHour())).status, 201);
});

test("the API refuses past or unreal times and unknown fields", async () => {
  const id = await newLead("INTERNAL");
  for (const body of [typed(new Date(Date.now() - 24 * HOUR)), typed(new Date(Date.now() - 60_000)), typed(new Date())]) {
    const refused = await call(admin, "POST", `/${id}/reminders`, body);
    assert.equal(refused.status, 400, JSON.stringify(body));
    assert.equal(refused.json.code, "INVALID_REMINDER_TIME");
  }
  for (const body of [{}, { date: "2027-02-30", time: "10:00" }, { date: "2027-02-01", time: "25:00" }, { ...inOneHour(), note: "x".repeat(501) }, { ...inOneHour(), createdById: counsellor.id }, { ...inOneHour(), organizationId: saas }])
    assert.equal((await call(admin, "POST", `/${id}/reminders`, body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.equal(await inOrg(internal, (tx) => tx.leadReminder.count({ where: { leadId: id } })), 0);
});

test("wrong permission, lead, workspace or organization is refused", async () => {
  const id = await newLead("INTERNAL");
  const others = await newLead("INTERNAL", false);
  const saasLead = await newLead("SAAS");
  assert.equal((await call(readOnly, "POST", `/${id}/reminders`, inOneHour())).status, 403, "no leads:update");
  assert.equal((await call(counsellor, "POST", `/${others}/reminders`, inOneHour())).status, 404, "a lead of someone else");
  assert.equal((await call(admin, "POST", `/${saasLead}/reminders`, inOneHour())).status, 404, "another organization");
  assert.equal((await call(teams.SAAS.admin, "POST", `/${saasLead}/reminders`, inOneHour())).status, 403, "SAAS");
  assert.ok(!("reminders" in (await call(teams.SAAS.admin, "GET", `/${saasLead}`)).json.data), "SAAS lead details are unchanged");
  for (const [organizationId, leadId] of [[internal, id], [internal, others], [saas, saasLead]] as const)
    assert.equal(await inOrg(organizationId, (tx) => tx.leadReminder.count({ where: { leadId } })), 0);
});

test("the creator and the employee the lead is assigned to are each notified once", async () => {
  const later = new Date(Date.now() + HOUR);
  const notified = async (id: string) => (await notices(internal, id)).map(({ userId }) => userId).sort();
  const remind = async (id: string) => assert.equal((await call(admin, "POST", `/${id}/reminders`, inOneHour())).status, 201);
  const assign = (id: string, assignedToId: string | null) => inOrg(internal, (tx) => tx.lead.update({ where: { id }, data: { assignedToId } }));

  const [different, moved, unassigned] = [await newLead("INTERNAL"), await newLead("INTERNAL"), await newLead("INTERNAL")];
  for (const id of [different, moved, unassigned]) await remind(id);
  await assign(moved, readOnly.id);
  await assign(unassigned, null);
  await Promise.all([sendDueReminders(internal, later), sendDueReminders(internal, later)]);
  assert.deepEqual(await notified(different), [admin.id, counsellor.id].sort());
  assert.deepEqual(await notified(moved), [admin.id, readOnly.id].sort(), "the employee it is assigned to now");
  assert.deepEqual(await notified(unassigned), [admin.id]);

  const last = await newLead("INTERNAL");
  await remind(last);
  const setStatus = (status: string) => inOrg(internal, (tx) => tx.user.update({ where: { id: counsellor.id }, data: { status } }));
  await setStatus("DISABLED");
  try {
    await sendDueReminders(internal, later);
  } finally {
    await setStatus("ACTIVE");
  }
  assert.deepEqual(await notified(last), [admin.id], "a deactivated employee is left out");
});

test("a reminder on your own lead is sent once, and only when it is due", async () => {
  const id = await newLead("INTERNAL");
  const deleted = await newLead("INTERNAL");
  for (const leadId of [id, deleted])
    assert.equal((await call(counsellor, "POST", `/${leadId}/reminders`, { ...inOneHour(), note: "Call back" })).status, 201);
  await inOrg(internal, (tx) => tx.lead.update({ where: { id: deleted }, data: { deletedAt: new Date() } }));

  await sendDueReminders(internal, new Date());
  assert.equal((await notices(internal, id)).length, 0, "not due yet");
  const later = new Date(Date.now() + HOUR);
  await sendDueReminders(saas, later);
  assert.equal((await notices(internal, id)).length, 0, "another organization does not send it");

  // Two API processes may check at the same moment.
  await Promise.all([sendDueReminders(internal, later), sendDueReminders(internal, later)]);
  await sendDueReminders(internal, later);
  const sent = await notices(internal, id);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].userId, counsellor.id);
  assert.equal(sent[0].payload.message, "Reminder for Asha: Call back");
  assert.equal((await notices(internal, deleted)).length, 0, "deleted leads are left out");
  assert.ok((await call(admin, "GET", `/${id}`)).json.data.reminders[0].notifiedAt);
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { BATCH_ACTION_PERMISSIONS, istDay } from "@crm/shared";
import { PrismaClient } from "../../generated/prisma/client.js";
import { addDays } from "./visa-validity.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { admissionRoleApiBoundary }, { admissionRouter }, { batchRouter }, { studentRouter }, { studentStaffRouter }, { errorHandler }, { seedAdmissionLookups }, { sendVisaAlerts }, { prisma }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../batches/routes.js"),
  import("../student/routes.js"),
  import("../student/staff-routes.js"),
  import("../../lib/errors.js"),
  import("./lookup-seed.js"),
  import("./visa-alerts.js"),
  import("../../lib/prisma.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const orgA = randomUUID(), orgB = randomUUID();
const user = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  officer: user(orgA, "ADMISSION"),
  otherOfficer: user(orgA, "ADMISSION"),
  counsellor: user(orgA, "COUNSELLOR"),
  otherCounsellor: user(orgA, "COUNSELLOR"),
  student: user(orgA, "STUDENT"),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
const samara = randomUUID(), kazan = randomUUID();
const asha = randomUUID(), ravi = randomUUID(), appAsha = randomUUID(), appRavi = randomUUID();
const batchId = randomUUID(), lateBatchId = randomUUID();
const statuses = new Map<string, string>();
let countryId = "";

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
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/batches", batchRouter);
app.use("/api/organization/students", studentStaffRouter);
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
const batches = "/api/organization/batches";
const saveVisa = (body: unknown) => call("admin", "PATCH", `/api/organization/admissions/applications/${appAsha}/visa`, body);
const luggage = (who: Who = "admin", batch = batchId, student = asha) => call(who, "POST", `${batches}/${batch}/students/${student}/luggage`);
const addToBatch = (batch = batchId, studentIds = [asha]) => call("admin", "POST", `${batches}/${batch}/students`, { studentIds });
const status = (category: string, code: string) => statuses.get(`${category}:${code}`)!;
const today = () => istDay(new Date());

/** The visa of an application, with its entry date so many days ago. */
const setVisa = (daysAgo: number | null, id = appAsha) => inOrg(orgA, (tx) => tx.collegeApplication.update({
  where: { id },
  data: { visaStatusId: status("college_application.visa_status", "RECEIVED"), visaReceivedOn: daysAgo === null ? null : new Date(addDays(today(), -daysAgo)), visaAlertDay: null },
}));
const joinBatch = (flyStatus = "NOT_FLY") => inOrg(orgA, async (tx) => {
  await tx.batch.update({ where: { id: batchId }, data: { flyStatus } });
  await tx.batchStudent.create({ data: { organizationId: orgA, batchId, studentId: asha } });
});
const notices = (type: string) => inOrg<Array<{ userId: string; payload: any }>>(orgA, (tx) => tx.notification.findMany({ where: { organizationId: orgA, type }, select: { userId: true, payload: true } }));
const readers = (rows: Array<{ userId: string }>) => rows.map(({ userId }) => userId).sort();
const everyone = [users.admin, users.officer, users.counsellor, users.student].map(({ id }) => id).sort();
const visaRow = async () => (await call("admin", "GET", `${batches}/students/assigned?search=asha`)).json.data[0];

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["notification", "auditLog", "batchStudent", "batch", "collegeApplicationHistory", "collegeApplication", "employeeCollegeAccess", "student", "lead", "branch", "college", "lookupValue", "userPermission", "roleGrant", "refreshToken", "user"])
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

test("visa countdown, luggage and alerts", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `visa-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      await tx.roleGrant.createMany({ data: ["batches:read", "batches:manage", ...BATCH_ACTION_PERMISSIONS, "applications:read", "applications:manage"]
        .map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })) });
      await seedAdmissionLookups(tx, organizationId);
    });
  await inOrg(orgA, async (tx) => {
    for (const { id, category, code } of await tx.lookupValue.findMany({ where: { organizationId: orgA } })) statuses.set(`${category}:${code}`, id);
    countryId = (await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } })).id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZX" } });
    const branchId = randomUUID(), leadId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `V-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    await tx.college.createMany({ data: [
      { id: samara, organizationId: orgA, name: "Samara University", city: "Samara", country: "Russia" },
      { id: kazan, organizationId: orgA, name: "Kazan University", city: "Kazan", country: "Russia" },
    ] });
    await tx.employeeCollegeAccess.createMany({ data: [
      { organizationId: orgA, employeeId: users.officer.id, collegeId: samara },
      { organizationId: orgA, employeeId: users.otherOfficer.id, collegeId: kazan },
    ] });
    await tx.lead.create({ data: { id: leadId, organizationId: orgA, ownerId: users.counsellor.id, assignedToId: users.counsellor.id, name: "Asha" } });
    for (const [id, fullName, extra, application] of [[asha, "Asha One", { userId: users.student.id, leadId }, appAsha], [ravi, "Ravi Two", {}, appRavi]] as const) {
      await tx.student.create({ data: { id, organizationId: orgA, branchId, stateId: state.id, fullName, phone: "9000000000", registrationNo: id, registrationId: id, registrationCompletedAt: new Date(), ...extra } });
      await tx.collegeApplication.create({ data: { id: application, organizationId: orgA, studentId: id, collegeId: samara, preference: 1, slug: `visa-${id}`, invitationStatusId: status("college_application.invitation_status", "RECEIVED") } });
    }
    await tx.batch.createMany({ data: [
      { id: batchId, organizationId: orgA, batchNo: "1", name: "Soon", collegeId: samara, departureDate: new Date(addDays(today(), 1)) },
      { id: lateBatchId, organizationId: orgA, batchNo: "2", name: "Later", collegeId: samara, departureDate: new Date(addDays(today(), 45)) },
    ] });
  });
  // Every subtest starts with students who are in no batch, have no visa and no ticket.
  const reset = () => inOrg(orgA, async (tx) => {
    const where = { organizationId: orgA };
    for (const model of ["notification", "auditLog", "batchStudent", "collegeApplicationHistory"]) await tx[model].deleteMany({ where });
    await tx.batch.updateMany({ where, data: { flyStatus: "NOT_FLY" } });
    await tx.student.updateMany({ where, data: { ticketStatusId: null, departureAt: null } });
    await tx.collegeApplication.updateMany({ where, data: { visaStatusId: null, visaReceivedOn: null, visaAlertDay: null } });
  });

  await t.test("the list shows the days left and offers luggage until day 44", async () => {
    await reset();
    await joinBatch();
    for (const [day, text, canAdd] of [[0, "90 days left", true], [30, "60 days left", true], [40, "50 days left", true], [44, "46 days left", true], [45, "45 days left", false], [90, "Expired", false]] as const) {
      await setVisa(day);
      const row = await visaRow();
      assert.ok(row.visa.text.endsWith(` · ${text}`), `day ${day}: ${row.visa.text}`);
      assert.equal(row.canAddLuggage, canAdd, `day ${day}`);
      assert.equal(row.luggageAddedAt, null);
    }
    await setVisa(null);
    assert.deepEqual([(await visaRow()).visa, (await visaRow()).canAddLuggage], [null, false]);
    assert.equal((await luggage()).status, 409, "the entry date is missing");
    await setVisa(3);
    const csv = await fetch(`http://127.0.0.1:${address.port}${batches}/export/assigned?format=csv&columns=visa,luggage`, { headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get("admin")!)}` } });
    assert.match(await csv.text(), /"Received, Entry: \d\d-\d\d-\d{4}, 87 days left","Not Added"/);
  });

  await t.test("luggage is added once, and the right people hear about it", async () => {
    await reset();
    await joinBatch();
    await setVisa(44);
    const clicks = await Promise.all([luggage(), luggage(), luggage()]);
    assert.deepEqual(clicks.map((click) => click.status).sort(), [200, 409, 409], JSON.stringify(clicks));
    assert.equal((await luggage()).status, 409);
    const row = await visaRow();
    assert.ok(row.luggageAddedAt);
    assert.equal(row.canAddLuggage, false);
    const sent = await notices("student.luggage_added");
    assert.deepEqual(readers(sent), everyone, "once each, and nobody without access to the student");
    assert.ok(sent.every(({ payload }) => payload.message === "Asha One: luggage added for batch 1 - Soon."));
    const history = (await call("admin", "GET", `${batches}/${batchId}/history`)).json.data;
    assert.deepEqual(history.map(({ action, details }: any) => [action, details.student]), [["batch.luggage_added", `Asha One (${asha})`]]);
    const updates = (await call("student", "GET", "/api/student/me/updates")).json.data.updates;
    assert.ok(updates.some(({ title }: any) => title === "Luggage added"));

    // Leaving the batch and coming back starts again.
    assert.equal((await call("admin", "POST", `${batches}/${batchId}/students/remove`, { studentIds: [asha] })).status, 200);
    assert.equal((await luggage()).status, 409, "not in the batch");
    assert.equal((await addToBatch()).status, 409, "the batch leaves tomorrow, on day 45");
    await setVisa(10);
    assert.equal((await addToBatch()).status, 200);
    assert.equal((await visaRow()).luggageAddedAt, null);
  });

  await t.test("luggage is refused on day 45, after the flight, without a visa, and for the wrong people", async () => {
    await reset();
    await joinBatch();
    assert.equal((await luggage()).status, 409, "no visa");
    await setVisa(45);
    const late = await luggage();
    assert.equal(late.status, 409);
    assert.match(JSON.stringify(late.json), /45 days have passed/);
    await setVisa(5);
    for (const who of ["officer", "counsellor", "student"] as const) assert.equal((await luggage(who)).status, 403, who);
    await inOrg(orgA, (tx) => tx.userPermission.create({ data: { id: randomUUID(), organizationId: orgA, userId: users.officer.id, permissionId: "batches:read", effect: "ALLOW", grantedBy: users.admin.id } }));
    assert.equal((await luggage("officer")).status, 403, "View alone is not enough");
    assert.equal((await luggage("foreignAdmin")).status, 409, "another organization finds nobody in this batch");
    assert.equal((await luggage("admin", lateBatchId)).status, 409, "another batch");
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: batchId }, data: { flyStatus: "FLY" } }));
    assert.match(JSON.stringify((await luggage()).json), /already flown/);
    assert.equal((await visaRow()).canAddLuggage, false);
    assert.equal((await notices("student.luggage_added")).length, 0);
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: batchId }, data: { flyStatus: "NOT_FLY" } }));
    await inOrg(orgA, (tx) => tx.userPermission.create({ data: { id: randomUUID(), organizationId: orgA, userId: users.officer.id, permissionId: "batches:add-students", effect: "ALLOW", grantedBy: users.admin.id } }));
    assert.equal((await luggage("officer")).status, 200, "Admission staff with the permission pass the role boundary");
    await inOrg(orgA, (tx) => tx.userPermission.deleteMany({ where: { organizationId: orgA } }));
  });

  await t.test("nobody joins a batch they cannot fly with, on any of the ways in", async () => {
    await reset();
    const setInDrawer = (batch: string) => call("admin", "PUT", `/api/organization/students/${asha}/batch`, { batchId: batch });
    const eligible = async (batch: string) => (await call("admin", "GET", `${batches}/${batch}/eligible-students?search=asha`)).json.data[0];
    // A visa still to come blocks nothing.
    assert.equal((await eligible(lateBatchId)).blockedReason, null);

    // The late batch departs 45 days from today: one day too late for a visa received today.
    await setVisa(0);
    assert.match((await eligible(lateBatchId)).blockedReason, /^The batch departs on .* last day to fly on this visa is /);
    const tooLate = await addToBatch(lateBatchId, [asha, ravi]);
    assert.equal(tooLate.status, 409);
    assert.match(JSON.stringify(tooLate.json), /Asha One: The batch departs on/);
    assert.equal((await setInDrawer(lateBatchId)).status, 409);
    assert.equal(await inOrg<number>(orgA, (tx) => tx.batchStudent.count({ where: { organizationId: orgA } })), 0, "nobody was added");
    // One day earlier is allowed.
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: lateBatchId }, data: { departureDate: new Date(addDays(today(), 44)) } }));
    assert.equal((await eligible(lateBatchId)).blockedReason, null);
    assert.equal((await addToBatch(lateBatchId)).status, 200);
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: lateBatchId }, data: { departureDate: new Date(addDays(today(), 45)) } }));

    await reset();
    await setVisa(45);
    assert.match((await eligible(batchId)).blockedReason, /^45 days have passed/);
    assert.match(JSON.stringify((await addToBatch()).json), /Asha One: 45 days have passed/);
    assert.equal((await setInDrawer(batchId)).status, 409);
    // Day 44, with a batch that leaves today.
    await setVisa(44);
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: batchId }, data: { departureDate: new Date(today()) } }));
    assert.equal((await setInDrawer(batchId)).status, 200);
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: batchId }, data: { departureDate: new Date(addDays(today(), 1)) } }));
  });

  await t.test("alerts go out once on days 30, 40 and 45, each with its own words", async () => {
    await reset();
    await setVisa(0);
    const entry = today();
    const onDay = (day: number) => new Date(`${addDays(entry, day)}T00:30:00+05:30`);
    const updatedAt = () => inOrg(orgA, async (tx) => (await tx.collegeApplication.findFirst({ where: { id: appAsha }, select: { updatedAt: true } })).updatedAt.getTime());
    const before = await updatedAt();
    const expected: Record<number, [string, string]> = {
      30: ["Asha One: 30 days of your visa have passed. 15 days are left to fly.", "Asha One: 30 days of your visa have passed. 15 days are left to fly."],
      40: ["Asha One: Only 5 days are left to fly. Contact your counsellor.", "Asha One: Only 5 days are left to fly. Contact the student and add them to a batch before the deadline."],
      45: ["Asha One: You cannot fly on this visa now. Please reapply for the visa.", "Asha One: You cannot fly on this visa now. Please reapply for the visa."],
    };
    for (const day of [0, 29, 30, 31, 39, 40, 44, 45, 46, 90]) {
      await inOrg(orgA, (tx) => tx.notification.deleteMany({ where: { organizationId: orgA } }));
      // Two servers at the same moment, and the next hour.
      await Promise.all([sendVisaAlerts(orgA, onDay(day)), sendVisaAlerts(orgA, onDay(day))]);
      assert.equal(await sendVisaAlerts(orgA, new Date(onDay(day).getTime() + 3_600_000)), 0);
      const sent = await notices("student.visa_alert");
      const messages = expected[day];
      assert.deepEqual(readers(sent), messages ? everyone : [], `day ${day}`);
      for (const { userId, payload } of sent) assert.equal(payload.message, messages![userId === users.student.id ? 0 : 1]);
    }
    assert.equal(await updatedAt(), before, "an alert does not move the application in the lists");
    assert.equal(await sendVisaAlerts(orgB, onDay(45)), 0);
  });

  await t.test("after a stop only the latest alert is sent, and the student reads it in Updates", async () => {
    await reset();
    await setVisa(42);
    assert.equal(await sendVisaAlerts(orgA), 1);
    const sent = await notices("student.visa_alert");
    assert.deepEqual(readers(sent), everyone);
    assert.ok(sent.every(({ payload }) => payload.day === 40 && payload.message.startsWith("Asha One: Only 3 days are left to fly.")));
    const updates = (await call("student", "GET", "/api/student/me/updates")).json.data.updates;
    assert.equal(updates.find(({ title }: any) => title === "Visa reminder").description, "Asha One: Only 3 days are left to fly. Contact your counsellor.");
  });

  await t.test("students who have flown, cancelled or lost the visa get no alert", async () => {
    await reset();
    await setVisa(45);
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: batchId }, data: { departureDate: new Date(addDays(today(), -10)) } }));
    await joinBatch("FLY");
    assert.equal(await sendVisaAlerts(orgA), 0, "the batch is marked Fly");
    const flown = await visaRow();
    assert.equal(flown.visa.daysLeft, 55, "the countdown stopped on the batch date");
    await inOrg(orgA, (tx) => tx.batch.update({ where: { id: batchId }, data: { flyStatus: "NOT_FLY", departureDate: new Date(addDays(today(), 1)) } }));
    const ticket = (code: string) => inOrg(orgA, (tx) => tx.student.update({ where: { id: asha }, data: { ticketStatusId: status("TICKET_STATUS", code), departureAt: new Date(Date.now() - 86_400_000) } }));
    await ticket("BOOKED");
    assert.equal(await sendVisaAlerts(orgA), 0, "the booked flight has left");
    const cancel = (cancelled: boolean) => inOrg(orgA, (tx) => tx.student.update({ where: { id: asha }, data: cancelled ? { cancelledAt: new Date(), cancelledById: users.admin.id, cancelReason: "Test" } : { cancelledAt: null, cancelledById: null, cancelReason: null } }));
    await ticket("CANCELLED");
    await cancel(true);
    assert.equal(await sendVisaAlerts(orgA), 0, "the registration is cancelled");
    await cancel(false);
    await inOrg(orgA, (tx) => tx.collegeApplication.update({ where: { id: appAsha }, data: { visaStatusId: status("college_application.visa_status", "APPLIED") } }));
    assert.equal(await sendVisaAlerts(orgA), 0, "a new visa is applied for");
    await setVisa(45);
    assert.equal(await sendVisaAlerts(orgA), 1);
  });

  await t.test("a new visa starts the countdown and the alerts again", async () => {
    await reset();
    const stored = () => inOrg(orgA, async (tx) => {
      const { visaReceivedOn, visaAlertDay } = await tx.collegeApplication.findFirst({ where: { id: appAsha } });
      return [visaReceivedOn?.toISOString().slice(0, 10) ?? null, visaAlertDay];
    });
    const old = addDays(today(), -45);
    assert.equal((await saveVisa({ status: "RECEIVED", receivedOn: addDays(today(), 1) })).status, 400, "not in the future");
    assert.equal((await saveVisa({ status: "RECEIVED", receivedOn: "31-12-2026" })).status, 400);
    assert.equal((await saveVisa({ status: "RECEIVED", validityDays: 90 })).status, 400, "the validity is fixed");
    assert.equal((await saveVisa({ status: "RECEIVED", receivedOn: old })).status, 200);
    assert.equal(await sendVisaAlerts(orgA), 1);
    assert.deepEqual(await stored(), [old, 45]);
    // Saving the same visa again is not a new one.
    assert.equal((await saveVisa({ status: "RECEIVED" })).status, 200);
    assert.equal((await saveVisa({ status: "RECEIVED", receivedOn: old })).status, 200);
    assert.deepEqual(await stored(), [old, 45]);
    assert.equal((await saveVisa({ status: "APPLIED" })).status, 200);
    assert.equal((await call("admin", "GET", `/api/organization/admissions/applications/${appAsha}`)).json.data.visa, null);
    assert.equal((await saveVisa({ status: "RECEIVED" })).status, 200);
    assert.deepEqual(await stored(), [today(), null], "received again without a date means today");
    const visa = (await call("admin", "GET", `/api/organization/admissions/applications/${appAsha}`)).json.data.visa;
    assert.deepEqual([visa.daysLeft, visa.canFly], [90, true]);
    assert.equal((await saveVisa({ status: "RECEIVED", receivedOn: addDays(today(), -30) })).status, 200);
    assert.equal(await sendVisaAlerts(orgA), 1, "a corrected date sends its own alert");
    assert.deepEqual(await stored(), [addDays(today(), -30), 30]);
  });

  await t.test("the migration takes the entry date from the status history", async () => {
    await reset();
    const sql = await readFile("../../prisma/migrations/20261231200000_visa_countdown_luggage/migration.sql", "utf8");
    const update = /UPDATE "CollegeApplication" a[\s\S]*?;/.exec(sql)![0].replaceAll("org_id", `'${orgA}'`);
    await inOrg(orgA, async (tx) => {
      const received = status("college_application.visa_status", "RECEIVED");
      await tx.collegeApplication.updateMany({ where: { organizationId: orgA }, data: { visaStatusId: received } });
      const at = (day: number, time: string) => new Date(`${addDays(today(), -day)}T${time}:00+05:30`);
      const saved = (applicationId: string, newValue: string, createdAt: Date) => ({ organizationId: orgA, applicationId, changedById: users.admin.id, eventType: "VISA_UPDATED", newValue, createdAt });
      await tx.collegeApplicationHistory.createMany({ data: [
        saved(appAsha, "RECEIVED", at(200, "10:00")), saved(appAsha, "APPLIED", at(100, "10:00")),
        // Received at 00:10 in India, which is still the day before in UTC, and saved again later.
        saved(appAsha, "RECEIVED", at(41, "00:10")), saved(appAsha, "RECEIVED", at(20, "10:00")),
        saved(appRavi, "RECEIVED", at(5, "10:00")),
      ] });
      await tx.$executeRawUnsafe(update);
    });
    const rows = await inOrg<any[]>(orgA, (tx) => tx.collegeApplication.findMany({ where: { organizationId: orgA }, select: { id: true, visaReceivedOn: true, visaAlertDay: true } }));
    const of = (id: string) => rows.find((row) => row.id === id);
    assert.deepEqual([of(appAsha).visaReceivedOn.toISOString().slice(0, 10), of(appAsha).visaAlertDay], [addDays(today(), -41), 40]);
    assert.deepEqual([of(appRavi).visaReceivedOn.toISOString().slice(0, 10), of(appRavi).visaAlertDay], [addDays(today(), -5), null]);
    assert.equal(await sendVisaAlerts(orgA), 0, "nobody is messaged about an old visa");
  });
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { BATCH_ACTION_PERMISSIONS, CONFIGURATION_PERMISSIONS, DROPDOWNS, istDay } from "@crm/shared";
import { allow, inOrg, orgA, orgB, samara, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { dropdownRouter }, { admissionRouter }, { admissionCellRouter }, { batchRouter }, { studentRouter }, { seedAdmissionLookups }, { sendVisaAlerts }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../admissions/routes.js"),
  import("../admission-cell/routes.js"),
  import("../batches/routes.js"),
  import("../student/routes.js"),
  import("../admissions/lookup-seed.js"),
  import("../admissions/visa-alerts.js"),
]);
const app = express();
// The database allows a single INTERNAL workspace, so the test workspaces are presented as INTERNAL by default.
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", { get: () => req.headers["x-test-workspace"] ?? "INTERNAL", set: () => undefined });
  next();
});
app.use(express.json());
app.use(cookieParser());
app.use("/api", admissionRoleApiBoundary);
app.use("/api/organization/dropdowns", dropdownRouter);
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/admission-cell", admissionCellRouter);
app.use("/api/organization/batches", batchRouter);
app.use("/api/student", studentRouter);
app.use(errorHandler);
// Never keeps the process open, so a failed clean-up shows its error instead of waiting.
const server = app.listen(0).unref();
const address = server.address();
assert.ok(address && typeof address !== "string");
after(() => new Promise((resolve) => server.close(resolve)));

const tokens = new Map<Who, string>();
const call = async (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const isForm = body instanceof FormData;
  const response = await fetch(`http://127.0.0.1:${address.port}/api${path.startsWith("/student/") ? "" : "/organization"}${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body && !isForm ? { "content-type": "application/json" } : {}), ...headers },
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  try { return { status: response.status, json: JSON.parse(text) as any, text }; } catch { return { status: response.status, json: null as any, text }; }
};
const ok = async (...args: Parameters<typeof call>) => {
  const { status, json, text } = await call(...args);
  assert.ok(status < 300, `${args[1]} ${args[2]} ${status} ${text}`);
  return json.data;
};
const refused = async (status: number, error: string, ...args: Parameters<typeof call>) => {
  const result = await call(...args);
  assert.deepEqual([result.status, result.json?.error], [status, error], `${args[1]} ${args[2]} ${result.text}`);
};
type Option = { id: string; code: string; label: string };
const add = async (key: string, label: string, worksLike?: string): Promise<Option> =>
  (await ok("admin", "POST", `/dropdowns/${key}/options`, { label, ...(worksLike ? { worksLike } : {}) })).options.find((option: any) => option.label === label);
const turn = (key: string, { id }: { id: string }, isActive: boolean) => ok("admin", "PUT", `/dropdowns/${key}/options/${id}/status`, { isActive });

const { mine, others } = students, batchId = randomUUID(), day = 86_400_000;
let first = "", second = "", other = "";
const url = (what = "", id = first) => `/admissions/applications/${id}${what && `/${what}`}`;
const open = (id = first, who: Who = "admin") => ok(who, "GET", url("", id));
const setApplication = (data: object, id = first) => inOrg(orgA, (tx) => tx.collegeApplication.update({ where: { id }, data }));
const stored = (id = first) => inOrg<any>(orgA, (tx) => tx.collegeApplication.findUniqueOrThrow({ where: { id } }));
const optionId = (category: string, code: string) => inOrg<string>(orgA, async (tx) => (await tx.lookupValue.findFirstOrThrow({ where: { organizationId: orgA, category, code } })).id);
const ticket = (status: string) => ({ airline: "Air", flightNumber: "A1", fromAirport: "DEL", toAirport: "KUF", departureAt: new Date(Date.now() + 5 * day).toISOString(), ticketRef: "PNR", status });

test("options of the admission dropdowns", async (t) => {
  // The shared clean-up removes the options before the records that use them.
  t.after(() => inOrg(orgA, async (tx) => {
    const where = { organizationId: orgA };
    for (const model of ["batchStudent", "batch", "collegeApplicationHistory", "collegeApplication", "employeeCollegeAccess", "notification", "studentDocumentEvent", "studentDocument"]) await tx[model].deleteMany({ where });
    await tx.student.updateMany({ where, data: { ticketStatusId: null } });
  }));
  for (const [organizationId, admin] of [[orgA, users.admin], [orgB, users.foreignAdmin]] as const)
    await inOrg(organizationId, async (tx) => {
      await seedAdmissionLookups(tx, organizationId);
      await tx.roleGrant.createMany({ data: [...CONFIGURATION_PERMISSIONS, "applications:read", "applications:manage", "colleges:read", "admission-cell:read", "batches:read", ...BATCH_ACTION_PERMISSIONS]
        .map((permission) => ({ id: randomUUID(), organizationId, role: admin.role, permission, scope: "ALL" })), skipDuplicates: true });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const { familyId } = await tx.refreshToken.findFirstOrThrow({ where: { userId: member.id }, select: { familyId: true } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
    });
  await allow("officer", ["applications:read", "applications:manage", "admission-cell:read"]);
  await inOrg(orgA, async (tx) => {
    const applications = await tx.collegeApplication.findMany({ where: { organizationId: orgA }, select: { id: true, studentId: true, preference: true } });
    const find = (studentId: string, preference: number) => applications.find((item: any) => item.studentId === studentId && item.preference === preference).id;
    [first, second, other] = [find(mine, 1), find(mine, 2), find(others, 1)];
    await tx.employeeCollegeAccess.create({ data: { organizationId: orgA, employeeId: users.officer.id, collegeId: samara } });
    await tx.student.update({ where: { id: mine }, data: { userId: users.student.id } });
    await tx.batch.create({ data: { id: batchId, organizationId: orgA, batchNo: "1", name: "Soon", collegeId: samara, departureDate: new Date(istDay(new Date(Date.now() + day))) } });
  });

  await t.test("the forms get the options in their order, without those the application sets itself", async () => {
    const { dropdowns } = await open();
    assert.deepEqual(Object.keys(dropdowns), ["application-status", "exam-status", "invitation-status", "visa-status", "flight-ticket-status"]);
    for (const key of ["exam-status", "invitation-status", "visa-status", "flight-ticket-status"] as const)
      assert.deepEqual(dropdowns[key], Object.entries(DROPDOWNS[key].options).map(([code, label]) => ({ code, label, isActive: true })), key);
    assert.equal(dropdowns["application-status"].some(({ code }: any) => code === "WITHDRAWN"), false);
    for (const status of ["WITHDRAWN", "NOTHING", "toString", "", "CUSTOM_0000000000000000"]) await refused(400, "VALIDATION_ERROR", "admin", "PATCH", url("status"), { status });
  });

  await t.test("an added application status follows every rule of the one it works like", async () => {
    const [ready, applied, letter, rejected] = [
      await add("application-status", "Papers Checked", "READY_FOR_SUBMISSION"), await add("application-status", "Sent By Courier", "APPLIED"),
      await add("application-status", "Offer In Hand", "ADMISSION_LETTER_RECEIVED"), await add("application-status", "Seat Refused", "REJECTED"),
    ];
    // Admission staff apply only what is ready, and only once.
    await ok("admin", "PATCH", url("status"), { status: "CREATED" });
    await refused(409, "APPLICATION_NOT_READY", "officer", "PATCH", url("status"), { status: applied.code });
    await ok("admin", "PATCH", url("status"), { status: ready.code });
    assert.deepEqual((await ok("officer", "PATCH", url("status"), { status: applied.code })).status, { code: "APPLIED", optionCode: applied.code, label: "Sent By Courier" });
    await refused(409, "ALREADY_APPLIED", "officer", "PATCH", url("status"), { status: applied.code });
    // A rejection needs its reason, and a letter status its letter.
    await refused(400, "VALIDATION_ERROR", "admin", "PATCH", url("status"), { status: rejected.code });
    await refused(409, "LETTER_REQUIRED", "admin", "PATCH", url("status"), { status: letter.code });
    // It opens the exam step, and it is found, counted and shown as Applied under its own name.
    await ok("admin", "PATCH", url("exam"), { examStatus: "SCHEDULED" });
    assert.deepEqual((await open()).status, { code: "APPLIED", optionCode: applied.code, label: "Sent By Courier" });
    for (const [status, found] of [["APPLIED", 1], [applied.code, 1], [ready.code, 0], ["CREATED", 0]] as const) {
      const rows = async (path: string) => (await ok("admin", "GET", path)).filter((row: any) => [row.id, row.applicationId, ...(row.applications ?? []).map(({ id }: any) => id)].includes(first)).length;
      assert.equal(await rows(`/admissions/applications?status=${status}`), found, status);
      assert.equal(await rows(`/admission-cell/applications?choice=1&status=${status}`), found, status);
    }
    assert.equal((await ok("officer", "GET", `/admissions/portal/applications?status=${applied.code}`)).length, 1);
    assert.equal((await ok("admin", "GET", "/admissions/overview")).statusSummary.applied, 1);
    const cell = (await ok("admin", "GET", "/admission-cell/applications?choice=2")).find((row: any) => row.applicationId === second);
    assert.deepEqual([cell.firstStatus, cell.firstStatusLabel, cell.status, cell.statusLabel, cell.examStatusLabel], ["APPLIED", "Sent By Courier", "CREATED", "Created", "Pending"]);
    // The student reads the name, and cannot change a college that was applied for.
    const portal = (await ok("student", "GET", "/student/me"));
    const preference = portal.preferences.find((item: any) => item.id === first);
    assert.deepEqual([preference.status.code, preference.status.label, preference.isSubmitted], ["APPLIED", "Sent By Courier", true]);
    const update = (await ok("student", "GET", "/student/me/updates")).updates.find((item: any) => item.statusLabel === "Sent By Courier");
    assert.equal(update.status, "APPLIED");
    assert.match(update.description, /Sent By Courier/);
    assert.equal(JSON.stringify(portal).includes("worksLike"), false);
    // The history keeps the chosen option itself.
    assert.ok(await inOrg(orgA, (tx) => tx.collegeApplicationHistory.findFirst({ where: { applicationId: first, eventType: "APPLICATION_STATUS", newValue: applied.code } })));
  });

  await t.test("a letter can be uploaded while an option like Applied is chosen", async (t) => {
    useFakeCloudinary(t);
    await inOrg(orgA, (tx) => tx.lookupValue.createMany({ data: [{ id: randomUUID(), organizationId: orgA, category: "student_document_type", code: "ADMISSION_LETTER", label: "Admission Letter" }], skipDuplicates: true }));
    const form = () => { const data = new FormData(); data.append("file", new File(["%PDF-1.4\n%test\n"], "letter.pdf", { type: "application/pdf" })); return data; };
    await refused(409, "ADMISSION_STEP_LOCKED", "admin", "POST", url("letter", second), form());
    await ok("admin", "POST", url("letter"), form());
    assert.deepEqual([(await open()).status.code, (await open()).status.optionCode], ["ADMISSION_LETTER_RECEIVED", undefined]);
    // The next step needs the letter and a finished exam, also when both are added options.
    const [offer, cleared] = [await inOrg<any>(orgA, (tx) => tx.lookupValue.findFirst({ where: { organizationId: orgA, label: "Offer In Hand" } })), await add("exam-status", "Cleared With Grace", "PASSED")];
    await ok("admin", "PATCH", url("status"), { status: offer.code });
    await refused(409, "ADMISSION_STEP_LOCKED", "admin", "POST", url("invitation/file"), form());
    await ok("admin", "PATCH", url("exam"), { examStatus: cleared.code });
    await ok("admin", "PATCH", url("invitation"), { status: "PENDING" });
    await ok("admin", "POST", url("invitation/file"), form());
    await refused(409, "ADMISSION_STEP_LOCKED", "admin", "PATCH", url("visa"), { status: "APPLIED" });
    await refused(409, "ADMISSION_STEP_LOCKED", "admin", "POST", url("visa/file"), form());
    await ok("admin", "PATCH", url("invitation"), { status: (await add("invitation-status", "Letter At Office", "RECEIVED")).code });
    await ok("admin", "PATCH", url("visa"), { status: "PENDING" });
    await ok("admin", "POST", url("visa/file"), form());
  });

  await t.test("added visa and ticket options drive the countdown, batches, luggage and alerts", async () => {
    const visa = await add("visa-status", "Visa In Hand", "RECEIVED"), waiting = await add("visa-status", "Embassy Query", "ON_HOLD"), booked = await add("flight-ticket-status", "Group Ticket", "BOOKED");
    const assigned = async (query = "") => (await ok("admin", "GET", `/batches/students/assigned?${query}`)).length;
    await ok("admin", "PATCH", url("visa"), { status: waiting.code });
    assert.equal((await open()).visa, null, "an option like On Hold is no visa");
    const receivedOn = istDay(new Date(Date.now() - 10 * day));
    assert.deepEqual((await ok("admin", "PATCH", url("visa"), { status: visa.code, receivedOn })).status.code, "RECEIVED");
    const details = await open();
    assert.deepEqual([details.visa.daysLeft, details.visaStatus], [80, { code: "RECEIVED", optionCode: visa.code, label: "Visa In Hand" }]);
    await ok("admin", "PATCH", url("visa"), { status: "RECEIVED" });
    await ok("admin", "PATCH", url("visa"), { status: visa.code });
    assert.equal((await stored()).visaReceivedOn.toISOString().slice(0, 10), receivedOn, "changing between the two is not a new visa");

    await ok("admin", "POST", `/batches/${batchId}/students`, { studentIds: [mine] });
    for (const [query, rows] of [["", 1], ["visa=RECEIVED", 1], ["visa=PENDING", 0], ["invitation=RECEIVED", 1], ["ticket=COMPLETED", 0]] as const) assert.equal(await assigned(query), rows, query);
    await ok("admin", "POST", `/batches/${batchId}/students/${mine}/luggage`);
    // A booked flight in the past stops the alerts, so they are checked before the ticket.
    assert.equal(await sendVisaAlerts(orgA, new Date(Date.now() + 20 * day)), 1);
    assert.equal((await ok("admin", "PATCH", `/admissions/students/${mine}/flight-ticket`, ticket(booked.code))).status, "BOOKED");
    // Everything is complete, so the student moves to the final list.
    assert.deepEqual([await assigned(), (await ok("admin", "GET", "/batches/students/final")).map(({ studentId, id }: any) => studentId ?? id)], [0, [mine]]);
    assert.match((await call("admin", "GET", "/batches/export/final?format=csv")).text, /"Received, Entry: /);
    await setApplication({ visaAlertDay: null });
    assert.equal(await sendVisaAlerts(orgA, new Date(Date.now() + 20 * day)), 0, "the flight has left");
    assert.deepEqual((await ok("student", "GET", "/student/me")).profile.flightTicket.status, { code: "BOOKED", optionCode: booked.code, label: "Group Ticket" });
  });

  await t.test("a switched-off option stays on its record, also when the record is saved again", async () => {
    const [type, mode] = [await add("exam-type", "Viva"), await add("exam-mode", "Phone")];
    await ok("admin", "PATCH", url("exam"), { examTypeId: type.id, examModeId: mode.id, examStatus: "PASSED" });
    const statuses = await inOrg<any[]>(orgA, (tx) => tx.lookupValue.findMany({ where: { organizationId: orgA, label: { in: ["Offer In Hand", "Cleared With Grace", "Letter At Office", "Visa In Hand", "Group Ticket"] } } }));
    const option = (label: string) => statuses.find((item) => item.label === label);
    await ok("admin", "PATCH", url("exam"), { examTypeId: type.id, examModeId: mode.id, examStatus: option("Cleared With Grace").code });
    const chosen = [["application-status", option("Offer In Hand")], ["exam-status", option("Cleared With Grace")], ["exam-type", type], ["exam-mode", mode], ["invitation-status", option("Letter At Office")], ["visa-status", option("Visa In Hand")], ["flight-ticket-status", option("Group Ticket")]] as const;
    const links = async () => {
      const { statusId, examStatusId, examTypeId, examModeId, invitationStatusId, visaStatusId, visaReceivedOn } = await stored();
      const { ticketStatusId } = await inOrg<any>(orgA, (tx) => tx.student.findUniqueOrThrow({ where: { id: mine } }));
      return [statusId, examStatusId, examTypeId, examModeId, invitationStatusId, visaStatusId, ticketStatusId, visaReceivedOn.getTime()];
    };
    const before = await links(), shown = await open();
    assert.deepEqual(before.slice(0, 7), chosen.map(([, { id }]) => id));
    for (const [key, item] of chosen) await turn(key, item, false);

    // Shown as before. The form gets the option as switched off, and new choices of type and mode leave it out.
    const now = await open();
    for (const field of ["status", "examStatus", "examType", "examMode", "invitationStatus", "visaStatus", "visa"]) assert.deepEqual(now[field], shown[field], field);
    assert.deepEqual(now.student.ticketStatus, shown.student.ticketStatus);
    assert.equal(now.dropdowns["visa-status"].find(({ code }: any) => code === option("Visa In Hand").code).isActive, false);
    assert.equal(now.examModes.some(({ id }: any) => id === mode.id), false);
    assert.equal((await ok("student", "GET", "/student/me")).preferences.find((item: any) => item.id === first).status.label, "Offer In Hand");

    // Saving every form with its value works and changes nothing.
    const save = async (id = first, studentId = mine) => [
      await call("admin", "PATCH", url("status", id), { status: option("Offer In Hand").code, remarks: "Same" }),
      await call("admin", "PATCH", url("exam", id), { examTypeId: type.id, examModeId: mode.id, examStatus: option("Cleared With Grace").code, remarks: "New remark" }),
      await call("admin", "PATCH", url("invitation", id), { status: option("Letter At Office").code }),
      await call("admin", "PATCH", url("visa", id), { status: option("Visa In Hand").code }),
      await call("admin", "PATCH", `/admissions/students/${studentId}/flight-ticket`, ticket(option("Group Ticket").code)),
    ].map(({ status }) => status);
    assert.deepEqual(await save(), [200, 200, 200, 200, 200]);
    assert.deepEqual(await links(), before);
    assert.equal((await stored()).remarks, "New remark");

    // Another record cannot choose it. Its steps are open, so only the option is refused.
    await setApplication({ statusId: await optionId("college_application.status", "ADMISSION_LETTER_RECEIVED"), letterFileKey: "test", examStatusId: await optionId("college_application.exam_status", "PASSED"), invitationStatusId: await optionId("college_application.invitation_status", "RECEIVED") }, other);
    assert.deepEqual(await save(other, others), [400, 400, 400, 400, 400]);
    await refused(400, "VALIDATION_ERROR", "admin", "PATCH", url("exam", other), { examTypeId: type.id, examStatus: "PASSED" });
    await refused(400, "VALIDATION_ERROR", "admin", "PATCH", url("exam", other), { examModeId: mode.id, examStatus: "PASSED" });
    // Once the record has another value, the switched-off one cannot come back.
    await ok("admin", "PATCH", url("visa"), { status: "RECEIVED" });
    await refused(400, "VALIDATION_ERROR", "admin", "PATCH", url("visa"), { status: option("Visa In Hand").code });
    for (const [key, item] of chosen) await turn(key, item, true);
  });

  await t.test("the backend refuses people without the permission, whatever the page shows", async () => {
    const code = (await add("application-status", "Counter Check", "CREATED")).code, { id } = await add("exam-mode", "Video Call");
    // Reading and changing the lists needs the permission for the whole organization. Admission staff stay out even with it.
    await allow("officer", CONFIGURATION_PERMISSIONS);
    for (const who of ["counsellor", "accounts", "officer", "student"] as const) {
      await refused(403, "FORBIDDEN", who, "GET", "/dropdowns");
      await refused(403, "FORBIDDEN", who, "POST", "/dropdowns/exam-mode/options", { label: "Mine" });
      await refused(403, "FORBIDDEN", who, "PATCH", `/dropdowns/exam-mode/options/${id}`, { label: "Mine" });
      await refused(403, "FORBIDDEN", who, "PUT", `/dropdowns/exam-mode/options/${id}/status`, { isActive: false });
      await refused(403, "FORBIDDEN", who, "DELETE", `/dropdowns/exam-mode/options/${id}`);
    }
    // An added option opens no application to anybody.
    for (const who of ["counsellor", "accounts", "student"] as const) assert.equal((await call(who, "PATCH", url("status"), { status: code })).status, 403, who);
    assert.equal((await call("officer", "PATCH", url("status", other), { status: code })).status >= 403, true, "a college the officer does not have");
    assert.equal((await call("admin", "PATCH", url("status"), { status: code }, { "x-test-workspace": "SAAS" })).status, 403);
    assert.equal((await call("foreignAdmin", "PATCH", url("status"), { status: code })).status, 404);
    // Options of another organization are neither listed nor accepted.
    const foreign = (await ok("foreignAdmin", "POST", "/dropdowns/application-status/options", { label: "Foreign", worksLike: "CREATED" })).options.find(({ label }: any) => label === "Foreign");
    const foreignMode = (await ok("foreignAdmin", "POST", "/dropdowns/exam-mode/options", { label: "Foreign" })).options.find(({ label }: any) => label === "Foreign");
    assert.equal((await call("admin", "GET", "/admissions/applications")).text.includes("Foreign"), false);
    await refused(400, "VALIDATION_ERROR", "admin", "PATCH", url("status"), { status: foreign.code });
    await refused(400, "VALIDATION_ERROR", "admin", "PATCH", url("exam"), { examModeId: foreignMode.id, examStatus: "PASSED" });
  });

  await t.test("the migration renames only the original names, and its rollback restores exactly those", async () => {
    const read = (file: string) => readFile(`../../prisma/migrations/20261231235000_admission_option_names/${file}.sql`, "utf8");
    const own = (sql: string) => sql.replaceAll("org_id", `'${orgA}'`);
    const up = own(/WITH names[\s\S]*?FROM renamed r;/.exec(await read("migration"))![0]);
    const [, restore, forget] = /(UPDATE "LookupValue"[\s\S]*?;)\s*(DELETE FROM "AuditLog"[\s\S]*?;)/.exec(await read("rollback"))!.map(own);
    const run = (...statements: string[]) => inOrg(orgA, async (tx) => { for (const sql of statements) await tx.$executeRawUnsafe(sql); });
    const keys = ["exam-status", "invitation-status", "visa-status", "flight-ticket-status"] as const;
    const categories = keys.map((key) => DROPDOWNS[key].category);
    const rows = () => inOrg<any[]>(orgA, (tx) => tx.lookupValue.findMany({ where: { organizationId: orgA, category: { in: categories } }, orderBy: { id: "asc" } }));
    const nameOf = (list: any[], category: string, code: string) => list.find((row) => row.category === category && row.code === code).label;
    await inOrg(orgA, async (tx) => {
      for (const key of keys) for (const code of Object.keys(DROPDOWNS[key].options)) await tx.lookupValue.updateMany({ where: { organizationId: orgA, category: DROPDOWNS[key].category, code }, data: { label: code.replaceAll("_", " ") } });
      await tx.lookupValue.updateMany({ where: { organizationId: orgA, category: "college_application.visa_status", code: "UNDER_PROCESSING" }, data: { label: "Embassy Checking" } });
    });
    const before = await rows();
    await run(up);
    const after = await rows();
    for (const key of keys) for (const [code, label] of Object.entries(DROPDOWNS[key].options))
      assert.equal(nameOf(after, DROPDOWNS[key].category, code), key === "visa-status" && code === "UNDER_PROCESSING" ? "Embassy Checking" : label, `${key} ${code}`);
    assert.deepEqual(after.map(({ label, ...row }) => row), before.map(({ label, ...row }) => row), "only names change");
    const written = () => inOrg<number>(orgA, (tx) => tx.auditLog.count({ where: { organizationId: orgA, metadata: { path: ["migration"], equals: "20261231235000_admission_option_names" } } }));
    assert.equal(await written(), 23);
    await run(up);
    assert.equal(await written(), 23, "running it again changes nothing");
    // A name edited after the migration survives the rollback.
    await inOrg(orgA, (tx) => tx.lookupValue.updateMany({ where: { organizationId: orgA, category: "TICKET_STATUS", code: "BOOKED" }, data: { label: "Ticket Ready" } }));
    await run(restore!, forget!);
    assert.deepEqual((await rows()).map(({ category, code, label }) => [category, code, label]), before.map(({ category, code, label }) => [category, code, category === "TICKET_STATUS" && code === "BOOKED" ? "Ticket Ready" : label]));
    assert.equal(await written(), 0);
  });
});

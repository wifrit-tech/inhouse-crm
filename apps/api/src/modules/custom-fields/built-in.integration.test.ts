import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { BUILT_IN_FIELDS, CONFIGURATION_PERMISSIONS, type CustomFieldFormKey } from "@crm/shared";
import { allow, fee, inOrg, orgA, orgB, paymentBody, samara, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { customFieldRouter }, { crmLeadRouter }, { admissionRouter }, { consultancyRouter }, { seedAdmissionLookups }, { seedLeadSources }, { createIntegrationLeadInTransaction }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../leads/crm-routes.js"),
  import("../admissions/routes.js"),
  import("../consultancy/routes.js"),
  import("../admissions/lookup-seed.js"),
  import("../leads/source-seed.js"),
  import("../leads/service.js"),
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
app.use("/api/organization/custom-fields", customFieldRouter);
app.use("/api/crm/leads", crmLeadRouter);
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/consultancy", consultancyRouter);
app.use(errorHandler);
// Never keeps the process open, so a failed clean-up shows its error instead of waiting.
const server = app.listen(0).unref();
const address = server.address();
assert.ok(address && typeof address !== "string");
after(() => new Promise((resolve) => server.close(resolve)));

const SAAS = { "x-test-workspace": "SAAS" };
const tokens = new Map<Who, string>();
const call = async (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const isForm = body instanceof FormData;
  const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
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
  return json?.data;
};
const refused = async (status: number, ...args: Parameters<typeof call>) => {
  const result = await call(...args);
  assert.equal(result.status, status, `${args[1]} ${args[2]} ${JSON.stringify(args[3])} ${result.text}`);
  return result.json?.message as string;
};
const signIn = async (organizationId: string, permissions: string[]) =>
  inOrg(organizationId, async (tx) => {
    await seedAdmissionLookups(tx, organizationId);
    await seedLeadSources(tx, organizationId);
    await tx.roleGrant.createMany({
      data: [...CONFIGURATION_PERMISSIONS, ...permissions].map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })),
      skipDuplicates: true,
    });
    for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
      const { familyId } = await tx.refreshToken.findFirstOrThrow({ where: { userId: member.id }, select: { familyId: true } });
      tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
    }
  });

const FIELDS = "/organization/custom-fields", LEADS = "/crm/leads", APPS = "/organization/admissions/applications", MONEY = `/organization/consultancy/students/${students.mine}`;
const fieldOf = async (form: CustomFieldFormKey, key: string, who: Who = "admin") =>
  (await ok(who, "GET", FIELDS)).find((item: any) => item.key === form).builtInFields.find((item: any) => item.key === key);
const path = (form: CustomFieldFormKey, key: string) => `${FIELDS}/${form}/built-in/${key}`;
const change = (form: CustomFieldFormKey, key: string, body: object) => ok("admin", "PATCH", path(form, key), body);
const hide = async (form: CustomFieldFormKey, ...keys: string[]) => { for (const key of keys) await ok("admin", "DELETE", path(form, key)); };
const restore = async (form: CustomFieldFormKey, ...keys: string[]) => { for (const key of keys) await ok("admin", "POST", `${path(form, key)}/restore`); };
const settings = (organizationId = orgA) => inOrg<any[]>(organizationId, (tx) => tx.builtInFieldSetting.findMany({ where: { organizationId } }));
const logs = (where: object) => inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, ...where }, orderBy: { createdAt: "asc" } }));
const phone = () => `9${String(randomInt(1_000_000_000)).padStart(9, "0")}`;
const lead = (extra: object = {}) => ({ name: "Asha", phone: phone(), source: "MANUAL", purpose: "COURSE_ENQUIRY", ...extra });
const leadRow = (id: string) => inOrg<any>(orgA, (tx) => tx.lead.findUniqueOrThrow({ where: { id }, select: { stateId: true, course: true, campaign: true, city: true, pincode: true } }));
const applicationRow = (id: string) =>
  inOrg<any>(orgA, (tx) => tx.collegeApplication.findUniqueOrThrow({ where: { id }, select: { examResult: true, remarks: true, invitationEntryDate: true } }));

test("the CRM's own fields: names, hiding and the three forms", async (t) => {
  useFakeCloudinary(t);
  t.after(async () => {
    for (const organizationId of [orgA, orgB])
      await inOrg(organizationId, async (tx) => {
        const where = { organizationId };
        for (const model of ["builtInFieldSetting", "customFieldValue", "customField"]) await tx[model].deleteMany({ where });
        await tx.leadImportRow.deleteMany({ where: { job: where } });
        await tx.consultancyEntry.deleteMany({ where: { ...where, type: "REVERSAL" } });
        for (const model of [
          "consultancyEntry", "consultancyAccount", "leadReminder", "leadClashAttempt", "leadActivity", "leadAssignment", "leadFollowUp", "collegeApplicationHistory",
          "collegeApplicationAssignmentHistory", "studentUpdate", "collegeApplication", "employeeCollegeAccess", "notification", "payment", "student", "lead", "leadImportJob",
        ]) await tx[model].deleteMany({ where });
      });
  });
  for (const organizationId of [orgA, orgB])
    await signIn(organizationId, ["leads:read", "leads:create", "leads:update", "leads:assign", "leads:import", "applications:read", "applications:manage", "students:write"]);
  await allow("officer", ["applications:read", "applications:manage"]);
  const stateId = await inOrg<string>(orgA, async (tx) => {
    await tx.employeeCollegeAccess.create({ data: { organizationId: orgA, employeeId: users.officer.id, collegeId: samara } });
    return (await tx.student.findUniqueOrThrow({ where: { id: students.mine }, select: { stateId: true } })).stateId;
  });
  const [{ id: applicationId }] = await inOrg<any[]>(orgA, (tx) => tx.collegeApplication.findMany({ where: { studentId: students.mine, collegeId: samara }, select: { id: true } })) as [{ id: string }];

  await t.test("without any change the forms get nothing new, and the settings list every field", async () => {
    const forms = await ok("admin", "GET", FIELDS);
    assert.deepEqual(forms.map(({ builtInFields }: any) => [builtInFields.length, builtInFields.filter(({ canRename }: any) => canRename).length, builtInFields.filter(({ hideEffect }: any) => hideEffect).length]),
      [[13, 13, 5], [26, 19, 3], [18, 17, 2]]);
    await ok("admin", "PUT", `${MONEY}/fee`, fee("90000", null));
    for (const address of [`${LEADS}/form-options`, `${APPS}/${applicationId}`, `${MONEY}/payment-form`]) assert.equal("builtInFields" in (await ok("admin", "GET", address)), false, address);
    assert.equal((await settings()).length, 0);
  });

  await t.test("a new name and help text reach only the form, and can be reset", async () => {
    await change("lead", "name", { label: "  Student   Name ", hint: "As in the passport" });
    await change("application", "invitationStatus", { label: "Invite Progress" });
    await change("consultancy-payment", "amount", { label: "Money Received" });
    assert.deepEqual((await ok("admin", "GET", `${LEADS}/form-options`)).builtInFields, { name: { label: "Student Name", hint: "As in the passport" } });
    assert.deepEqual((await ok("admin", "GET", `${APPS}/${applicationId}`)).builtInFields, { invitationStatus: { label: "Invite Progress" } });
    assert.deepEqual((await ok("officer", "GET", `${APPS}/${applicationId}`)).builtInFields, { invitationStatus: { label: "Invite Progress" } });
    assert.deepEqual((await ok("admin", "GET", `${MONEY}/payment-form`)).builtInFields, { amount: { label: "Money Received" } });
    // The API names stay.
    assert.equal((await ok("admin", "POST", LEADS, lead({ name: "Same API" }))).name, "Same API");
    assert.deepEqual([(await fieldOf("lead", "name")).label, (await fieldOf("lead", "name")).originalLabel], ["Student Name", "Full Name"]);
    const [log] = await logs({ recordType: "BuiltInField", recordId: "name" });
    assert.deepEqual([log.action, log.actorUserId, log.metadata.oldValue, log.metadata.newValue],
      ["custom_field.built_in_changed", users.admin.id, { label: "Full Name", hint: null }, { label: "Student Name", hint: "As in the passport" }]);
    // Saving the same again is not a change. Typing the original name is a reset too.
    await change("lead", "name", { label: "Student Name" });
    await change("lead", "name", { label: "Full Name" });
    assert.deepEqual((await ok("admin", "GET", `${LEADS}/form-options`)).builtInFields, { name: { hint: "As in the passport" } });
    for (const [form, key] of [["lead", "name"], ["application", "invitationStatus"], ["consultancy-payment", "amount"]] as const) await change(form, key, { label: null, hint: null });
    assert.equal((await settings()).length, 0);
    assert.equal((await logs({ recordType: "BuiltInField", recordId: "name" })).length, 3);
  });

  await t.test("a name is used only once in a form, and the original names stay reserved", async () => {
    const custom = (await ok("admin", "POST", `${FIELDS}/lead/fields`, { label: "Passport No.", type: "TEXT" })).fields[0];
    await change("lead", "campaign", { label: "Intake" });
    for (const label of ["intake", "Passport No", "Phone Number", "phone", "State", "NEET Score"]) await refused(409, "admin", "PATCH", path("lead", "course"), { label });
    for (const label of ["Intake", "Campaign", "Course"]) await refused(409, "admin", "POST", `${FIELDS}/lead/fields`, { label, type: "TEXT" });
    await refused(409, "admin", "PATCH", `${FIELDS}/lead/fields/${custom.id}`, { label: "INTAKE" });
    for (const body of [{}, { label: "" }, { label: "???" }, { label: "x".repeat(101) }, { hint: "x".repeat(201) }, { label: "A1", type: "TEXT" }, { label: "A1", organizationId: orgB }])
      await refused(400, "admin", "PATCH", path("lead", "course"), body);
    // Its own shorter name is fine, and so is the same name in another form.
    await change("lead", "course", { label: "Course" });
    await change("application", "airline", { label: "Intake" });
    // Two people choosing the same name at once: one of them is told.
    const both = await Promise.all(["area", "pincode"].map((key) => call("admin", "PATCH", path("lead", key), { label: "Same Name" })));
    assert.deepEqual(both.map(({ status }) => status).sort(), [200, 409]);
    await ok("admin", "DELETE", `${FIELDS}/lead/fields/${custom.id}`);
    for (const key of ["campaign", "course", "area", "pincode"]) await change("lead", key, { label: null });
    await change("application", "airline", { label: null });
    assert.equal((await settings()).length, 0);
  });

  await t.test("the server refuses to hide every field the CRM needs, and to rename what has no free name", async () => {
    for (const [form, fields] of Object.entries(BUILT_IN_FIELDS) as Array<[CustomFieldFormKey, (typeof BUILT_IN_FIELDS)["lead"]]>)
      for (const { key, neededFor, canRename } of fields) {
        if (neededFor) assert.ok((await refused(409, "admin", "DELETE", path(form, key))).includes(neededFor), `${form} ${key}`);
        if (!canRename) await refused(409, "admin", "PATCH", path(form, key), { label: "Another" });
      }
    for (const [form, key] of [["lead", "unknown"], ["lead", "visaStatus"], ["student", "name"]]) await refused(404, "admin", "DELETE", `${FIELDS}/${form}/built-in/${key}`);
    assert.equal((await settings()).length, 0);
    // The question before hiding knows what is hidden already.
    assert.match((await fieldOf("lead", "area")).hideEffect, /only by Pincode/);
    await hide("lead", "pincode");
    assert.match((await fieldOf("lead", "area")).hideEffect, /no longer be matched to a branch/);
    await refused(409, "admin", "PATCH", path("lead", "pincode"), { label: "Post Code" });
    await restore("lead", "pincode");
  });

  await t.test("each permission opens only its own action, and another workspace is not affected", async () => {
    const actions = [["PATCH", path("lead", "state"), { label: "Region" }], ["DELETE", path("lead", "state")], ["POST", `${path("lead", "state")}/restore`]] as const;
    for (const who of ["accounts", "counsellor", "officer", "student"] as const) for (const [method, address, body] of actions) await refused(403, who, method, address, body);
    await allow("accounts", ["custom-fields:view", "custom-fields:edit"]);
    await ok("accounts", "PATCH", path("lead", "state"), { label: "Region" });
    for (const [method, address] of actions.slice(1)) await refused(403, "accounts", method, address);
    // A permission for own or team records is not enough.
    await inOrg(orgA, (tx) => tx.roleGrant.create({ data: { id: randomUUID(), organizationId: orgA, role: "COUNSELLOR", permission: "custom-fields:delete", scope: "TEAM" } }));
    await refused(403, "counsellor", "DELETE", path("lead", "state"));
    await hide("lead", "state");
    assert.deepEqual([(await fieldOf("lead", "state", "foreignAdmin")).label, (await fieldOf("lead", "state", "foreignAdmin")).isHidden, (await settings(orgB)).length], ["State", false, 0]);
    await ok("foreignAdmin", "POST", `${path("lead", "state")}/restore`);
    assert.equal((await fieldOf("lead", "state")).isHidden, true);
    await restore("lead", "state");
    await change("lead", "state", { label: null });
  });

  const LEAD_FIELDS = ["state", "course", "campaign", "area", "pincode"];
  const details = { stateId, course: "MBBS", campaign: "Winter", areaName: "Andheri West", pincode: "400053" };

  await t.test("lead form: saving keeps the values of all five hidden fields, and restoring shows them again", async () => {
    const { id } = await ok("admin", "POST", LEADS, lead(details)), before = await leadRow(id), seen = await ok("admin", "GET", `${LEADS}/${id}`);
    assert.deepEqual([before.stateId, before.course, before.campaign, before.pincode, seen.areaName], [stateId, "MBBS", "Winter", "400053", "Andheri West"]);
    await hide("lead", ...LEAD_FIELDS);
    assert.deepEqual((await ok("admin", "GET", `${LEADS}/form-options`)).builtInFields, Object.fromEntries(LEAD_FIELDS.map((key) => [key, { isHidden: true }])));
    // What the form sends now: everything but the hidden fields.
    await ok("admin", "PATCH", `${LEADS}/${id}`, { name: "Asha Rao", phone: phone(), source: "MANUAL", purpose: "ADMISSION" });
    assert.deepEqual(await leadRow(id), before);
    // The details still show them, and a new lead can be saved without them.
    const after = await ok("admin", "GET", `${LEADS}/${id}`);
    for (const key of ["course", "campaign", "areaName", "pincode", "state"]) assert.deepEqual(after[key], seen[key], key);
    await ok("admin", "POST", LEADS, lead());
    await restore("lead", ...LEAD_FIELDS);
    assert.equal("builtInFields" in (await ok("admin", "GET", `${LEADS}/form-options`)), false);
    assert.deepEqual(await leadRow(id), before);
  });

  await t.test("CSV import and website leads save hidden fields as before", async () => {
    await hide("lead", ...LEAD_FIELDS);
    const form = new FormData(), number = phone();
    form.append("file", new Blob([["Name,Phone,Source,Course,Campaign", `Import A,${number},Manual,BDS,Summer`].join("\n")], { type: "text/csv" }), "leads.csv");
    const { jobId } = await ok("admin", "POST", `${LEADS}/import/analyze`, form);
    await ok("admin", "PUT", `${LEADS}/import/drafts/${jobId}/mapping`, {
      mapping: Object.fromEntries(["name", "phone", "source", "course", "campaign"].map((key, column) => [key, { column, match: "name" }])),
    });
    await ok("admin", "POST", `${LEADS}/import/drafts/${jobId}/confirm`);
    let job: any;
    for (let attempt = 0; attempt < 150 && !job?.finishedAt; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      job = await ok("admin", "GET", `${LEADS}/import/jobs/${jobId}`);
    }
    const imported = await inOrg<any>(orgA, (tx) => tx.lead.findFirst({ where: { organizationId: orgA, name: "Import A" }, select: { course: true, campaign: true } }));
    assert.deepEqual(imported, { course: "BDS", campaign: "Summer" }, JSON.stringify(job));
    const actor = { organizationId: orgA, userId: users.admin.id, workspaceType: "INTERNAL", scope: "ALL" } as const;
    const website = await inOrg(orgA, (tx) => createIntegrationLeadInTransaction(tx, actor, { name: "Form", phone: phone(), source: "WEBSITE", purpose: "DEMO_REQUEST", status: "NEW", course: "MBBS", campaign: "Site", pincode: "400053" }));
    const saved = await leadRow(website.id);
    assert.deepEqual([saved.course, saved.campaign, saved.pincode], ["MBBS", "Site", "400053"]);
    await restore("lead", ...LEAD_FIELDS);
  });

  await t.test("application: saving the exam and the invitation keeps the result, the remarks and the date while they are hidden", async () => {
    const exam = (body: object) => ok("officer", "PATCH", `${APPS}/${applicationId}/exam`, { examStatus: "COMPLETED", ...body });
    const invitation = (body: object) => ok("officer", "PATCH", `${APPS}/${applicationId}/invitation`, { status: "RECEIVED", ...body });
    await exam({ result: "85 marks", remarks: "Good" });
    await invitation({ entryDate: "2027-03-01" });
    const before = await applicationRow(applicationId);
    assert.deepEqual([before.examResult, before.remarks, before.invitationEntryDate.toISOString().slice(0, 10)], ["85 marks", "Good", "2027-03-01"]);
    await hide("application", "examResult", "examRemarks", "invitationEntryDate");
    // As the form sends it, without the fields, and with empty ones from a form that was open before.
    for (const body of [{ result: "85 marks", remarks: "Good" }, {}, { result: null, remarks: null }]) {
      await exam(body);
      assert.deepEqual(await applicationRow(applicationId), before, JSON.stringify(body));
    }
    for (const body of [{ entryDate: "2027-03-01" }, {}, { entryDate: null }]) {
      await invitation(body);
      assert.deepEqual(await applicationRow(applicationId), before, JSON.stringify(body));
    }
    await restore("application", "examResult", "examRemarks", "invitationEntryDate");
    const shown = await ok("admin", "GET", `${APPS}/${applicationId}`);
    assert.deepEqual([shown.examResult, shown.remarks, shown.invitationEntryDate.slice(0, 10), "builtInFields" in shown], ["85 marks", "Good", "2027-03-01", false]);
    // Shown again, they can be emptied as before.
    await exam({ result: null });
    await invitation({ entryDate: null });
    const emptied = await applicationRow(applicationId);
    assert.deepEqual([emptied.examResult, emptied.invitationEntryDate], [null, null]);
  });

  await t.test("payment: earlier payments and concessions stay, and nobody gives a concession while it is hidden", async () => {
    const ledgerId = (await ok("admin", "POST", "/organization/consultancy/ledgers", { name: "Main" })).id;
    const form = () => ok("admin", "GET", `${MONEY}/payment-form`);
    const pay = async (fields: Record<string, string> = {}) => call("admin", "POST", `${MONEY}/payments`, paymentBody({ ledgerId, currentDues: String((await form()).fee.dues), ...fields }));
    const entries = () => inOrg<any[]>(orgA, (tx) => tx.consultancyEntry.findMany({ where: { organizationId: orgA }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
    const lines = async () => (await ok("admin", "GET", `${MONEY}/statement`)).lines;
    const reverse = (id: string) => ok("admin", "POST", `${MONEY}/entries/${id}/reversal`, { reason: "Wrong entry.", requestId: randomUUID() });

    // Everything is settled with a concession, then the payment alone is taken back, so there is something to collect again.
    const first = await pay({ restAsConcession: "true" });
    assert.equal(first.status, 201, first.text);
    assert.ok(Number(first.json.data.concession) > 0);
    await reverse(first.json.data.entryId);
    const before = await entries(), linesBefore = await lines();
    assert.ok(Number((await form()).fee.dues) > 0);

    await hide("consultancy-payment", "feeName", "concession");
    assert.deepEqual((await form()).builtInFields, { feeName: { isHidden: true }, concession: { isHidden: true } });
    assert.match((await pay({ amount: "100", restAsConcession: "true" })).json.message, /Concessions are switched off/);
    assert.deepEqual(await entries(), before, "a refused payment saves nothing");
    const second = await pay({ amount: "100", restAsConcession: "false" });
    assert.equal(second.status, 201, second.text);
    const saved = await entries(), linesAfter = await lines();
    for (const entry of before) assert.deepEqual(saved.find(({ id }) => id === entry.id), entry);
    // The receipt is printed from the same line.
    for (const line of linesBefore) assert.deepEqual(linesAfter.find(({ id }: any) => id === line.id), line);
    assert.equal(saved.find(({ id }) => id === second.json.data.entryId).particulars, "Consultancy Fee");

    await restore("consultancy-payment", "feeName", "concession");
    const third = await pay({ amount: "100", restAsConcession: "true" });
    assert.equal(third.status, 201, third.text);
    assert.ok(Number(third.json.data.concession) > 0);
  });

  await t.test("a SAAS workspace can neither see nor change the settings, and its lead form works as before although settings are saved", async () => {
    await change("lead", "course", { label: "Programme Wanted" });
    await hide("lead", "state", "campaign", "area", "pincode");
    const before = await settings();
    for (const [method, address, body] of [
      ["GET", FIELDS], ["PATCH", path("lead", "course"), { label: "Other" }], ["DELETE", path("lead", "course")], ["POST", `${path("lead", "state")}/restore`],
    ] as const) await refused(403, "admin", method, address, body, SAAS);
    assert.deepEqual(await settings(), before);
    await refused(403, "admin", "GET", `${LEADS}/form-options`, undefined, SAAS);

    const { id } = await ok("admin", "POST", LEADS, lead(details), SAAS);
    const saved = await leadRow(id);
    assert.deepEqual([saved.stateId, saved.course, saved.campaign, saved.pincode], [stateId, "MBBS", "Winter", "400053"]);
    await ok("admin", "PATCH", `${LEADS}/${id}`, { course: "BDS", campaign: "Spring", pincode: null }, SAAS);
    const changed = await leadRow(id);
    assert.deepEqual([changed.stateId, changed.course, changed.campaign, changed.pincode], [stateId, "BDS", "Spring", null]);
    const seen = await ok("admin", "GET", `${LEADS}/${id}`, undefined, SAAS);
    assert.equal("builtInFields" in seen, false);
    assert.equal(JSON.stringify(seen).includes("Programme Wanted"), false);
    await restore("lead", "state", "campaign", "area", "pincode");
    await change("lead", "course", { label: null });
    assert.equal((await settings()).length, 0);
  });
});

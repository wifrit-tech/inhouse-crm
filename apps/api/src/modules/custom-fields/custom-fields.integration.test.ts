import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { CONFIGURATION_PERMISSIONS, istDay, MAX_CUSTOM_FIELDS } from "@crm/shared";
import { allow, inOrg, orgA, orgB, users, type Who } from "../consultancy/consultancy-test-setup.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { customFieldRouter }, { crmLeadRouter }, { seedAdmissionLookups }, { seedLeadSources }, { createIntegrationLeadInTransaction }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../leads/crm-routes.js"),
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
    await tx.roleGrant.createMany({
      data: [...CONFIGURATION_PERMISSIONS, ...permissions].map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })),
      skipDuplicates: true,
    });
    for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
      const { familyId } = await tx.refreshToken.findFirstOrThrow({ where: { userId: member.id }, select: { familyId: true } });
      tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
    }
  });
const clearFields = (organizationId: string) => inOrg(organizationId, async (tx) => {
  await tx.customFieldValue.deleteMany({ where: { organizationId } });
  await tx.customField.deleteMany({ where: { organizationId } });
});
const FIELDS = "/organization/custom-fields";
type Field = { id: string; label: string; options: Array<{ id: string; label: string; isActive: boolean; isUsed: boolean }>; [name: string]: any };
const formOf = async (form: string, who: Who = "admin"): Promise<{ recordCount: number | null; fields: Field[] }> => (await ok(who, "GET", FIELDS)).find(({ key }: any) => key === form);
const add = async (form: string, label: string, type = "TEXT", extra: object = {}, who: Who = "admin"): Promise<Field> =>
  (await ok(who, "POST", `${FIELDS}/${form}/fields`, { label, type, ...extra })).fields.find((field: Field) => field.label === label);
const change = (form: string, { id }: { id: string }, body: object) => ok("admin", "PATCH", `${FIELDS}/${form}/fields/${id}`, body);
const remove = (form: string, { id }: { id: string }) => ok("admin", "DELETE", `${FIELDS}/${form}/fields/${id}`);

const LEADS = "/crm/leads";
const phone = () => `9${String(randomInt(1_000_000_000)).padStart(9, "0")}`;
const body = (extra: object = {}) => ({ name: "Asha", phone: phone(), source: "MANUAL", purpose: "COURSE_ENQUIRY", ...extra });
const create = (extra: object = {}, who: Who = "admin") => ok(who, "POST", LEADS, body(extra));
const open = (id: string, headers?: Record<string, string>) => ok("admin", "GET", `${LEADS}/${id}`, undefined, headers);
const valueOf = async (id: string, field: { id: string }) => (await open(id)).customFields?.find((item: Field) => item.id === field.id)?.value;
const rows = (where: object) => inOrg<any[]>(orgA, (tx) => tx.customFieldValue.findMany({ where: { organizationId: orgA, ...where } }));
const logs = (where: object) => inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, ...where }, orderBy: { createdAt: "asc" } }));
const soon = () => new Date(Date.now() + 3_600_000).toISOString();
const importCsv = async (lines: string[]) => {
  const form = new FormData();
  form.append("file", new Blob([["Name,Phone,Source", ...lines].join("\n")], { type: "text/csv" }), "leads.csv");
  const { jobId } = await ok("admin", "POST", `${LEADS}/import/analyze`, form);
  await ok("admin", "PUT", `${LEADS}/import/drafts/${jobId}/mapping`, { mapping: { name: { column: 0, match: "name" }, phone: { column: 1, match: "name" }, source: { column: 2, match: "name" } } });
  await ok("admin", "POST", `${LEADS}/import/drafts/${jobId}/confirm`);
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const job = await ok("admin", "GET", `${LEADS}/import/jobs/${jobId}`);
    if (job.finishedAt) return job;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The import did not finish");
};

test("custom fields: settings and the lead form", async (t) => {
  t.after(async () => {
    for (const organizationId of [orgA, orgB]) {
      await clearFields(organizationId);
      await inOrg(organizationId, async (tx) => {
        const where = { organizationId };
        await tx.leadImportRow.deleteMany({ where: { job: where } });
        for (const model of ["leadReminder", "leadClashAttempt", "leadActivity", "leadAssignment", "leadFollowUp", "notification"]) await tx[model].deleteMany({ where });
        await tx.collegeApplication.deleteMany({ where });
        for (const model of ["payment", "student", "lead", "leadImportJob"]) await tx[model].deleteMany({ where });
      });
    }
  });
  const permissions = ["leads:read", "leads:create", "leads:update", "leads:assign", "leads:mark-lost", "leads:import"];
  for (const organizationId of [orgA, orgB]) {
    await signIn(organizationId, permissions);
    await inOrg(organizationId, (tx) => seedLeadSources(tx, organizationId));
  }

  await t.test("without any field the lead form, its options and the lead are exactly as before", async () => {
    const forms = await ok("admin", "GET", FIELDS);
    assert.deepEqual(forms.map(({ key, label, maxFields, fields }: any) => [key, label, maxFields, fields.length]),
      [["lead", "Lead", 30, 0], ["application", "Application", 30, 0], ["consultancy-payment", "Cons Fee Payment", 30, 0]]);
    const lead = await create();
    for (const data of [lead, await open(lead.id), await ok("admin", "GET", `${LEADS}/form-options`), await ok("admin", "PATCH", `${LEADS}/${lead.id}`, { course: "MBBS" })])
      assert.equal("customFields" in data, false);
    assert.equal((await logs({ action: { startsWith: "custom_field" } })).length, 0);
    // The form may send an empty list, and an empty change is still refused.
    await ok("admin", "PATCH", `${LEADS}/${lead.id}`, { course: "MBBS", customFields: {} });
    await refused(400, "admin", "PATCH", `${LEADS}/${lead.id}`, {});
  });

  await t.test("only who holds the permission for the whole organization opens the settings, and only in INTERNAL", async () => {
    for (const who of ["accounts", "counsellor", "officer", "student"] as const) await refused(403, who, "GET", FIELDS);
    await refused(403, "admin", "GET", FIELDS, undefined, SAAS);
    await refused(403, "admin", "POST", `${FIELDS}/lead/fields`, { label: "X1", type: "TEXT" }, SAAS);
    // Each permission opens only its own action.
    await allow("accounts", ["custom-fields:view"]);
    await ok("accounts", "GET", FIELDS);
    const field = await add("lead", "Own Action");
    for (const [method, path, data] of [
      ["POST", "/lead/fields", { label: "X2", type: "TEXT" }], ["PATCH", `/lead/fields/${field.id}`, { label: "X3" }], ["PUT", "/lead/order", { fieldIds: [field.id] }],
      ["DELETE", `/lead/fields/${field.id}`], ["POST", `/lead/fields/${field.id}/restore`],
    ] as const) await refused(403, "accounts", method, `${FIELDS}${path}`, data);
    await allow("accounts", ["custom-fields:add"]);
    await add("lead", "By Accounts", "TEXT", {}, "accounts");
    await refused(403, "accounts", "DELETE", `${FIELDS}/lead/fields/${field.id}`);
    // A permission for own or team records is not enough.
    await inOrg(orgA, (tx) => tx.roleGrant.create({ data: { id: randomUUID(), organizationId: orgA, role: "COUNSELLOR", permission: "custom-fields:view", scope: "TEAM" } }));
    await refused(403, "counsellor", "GET", FIELDS);
    // Another workspace has its own fields.
    assert.equal((await formOf("lead", "foreignAdmin")).fields.length, 0);
    await refused(404, "foreignAdmin", "PATCH", `${FIELDS}/lead/fields/${field.id}`, { label: "Taken Over" });
    await refused(404, "admin", "GET", `${FIELDS}/lead`);
    await refused(404, "admin", "POST", `${FIELDS}/student/fields`, { label: "X4", type: "TEXT" });
    for (const { id } of (await formOf("lead")).fields) await remove("lead", { id });
    assert.equal((await formOf("lead")).fields.length, 0);
  });

  await t.test("names are checked against the form, other fields and deleted fields", async () => {
    const passport = await add("lead", "Passport No.");
    for (const label of ["", "   ", "???", "x".repeat(101)]) await refused(400, "admin", "POST", `${FIELDS}/lead/fields`, { label, type: "TEXT" });
    for (const label of ["passport no", "PASSPORT-NO", "Phone Number", "full name", "Lead  Source"]) await refused(409, "admin", "POST", `${FIELDS}/lead/fields`, { label, type: "TEXT" });
    for (const extra of [{ type: "FILE" }, { type: "TEXT", organizationId: orgB }, { type: "TEXT", options: [{ label: "A" }] }, { type: "DROPDOWN" }, { type: "DROPDOWN", options: [] }])
      await refused(400, "admin", "POST", `${FIELDS}/lead/fields`, { label: "Other", ...extra });
    await refused(409, "admin", "POST", `${FIELDS}/lead/fields`, { label: "Other", type: "DROPDOWN", options: [{ label: "Yes!" }, { label: "yes" }] });
    // The same name is free in another form, and the type can never be changed.
    await add("application", "Passport No.");
    await refused(400, "admin", "PATCH", `${FIELDS}/lead/fields/${passport.id}`, { type: "NUMBER" });
    const other = await add("lead", "Father Job");
    await refused(409, "admin", "PATCH", `${FIELDS}/lead/fields/${other.id}`, { label: "Passport No" });
    // A new spelling of its own name is fine.
    await change("lead", passport, { label: "Passport Number", hint: "As printed" });
    assert.deepEqual((await formOf("lead")).fields.map(({ label, hint }) => [label, hint]), [["Passport Number", "As printed"], ["Father Job", null]]);

    const lead = await create({ customFields: { [passport.id]: "P-1" } });
    assert.match((await call("admin", "DELETE", `${FIELDS}/lead/fields/${passport.id}`)).json.message, /old values are kept/);
    assert.match(await refused(409, "admin", "POST", `${FIELDS}/lead/fields`, { label: "passport number", type: "TEXT" }), /was deleted/);
    await refused(409, "admin", "PATCH", `${FIELDS}/lead/fields/${passport.id}`, { label: "New Name" });
    assert.deepEqual((await formOf("lead")).fields.map(({ label, isHidden, valueCount }) => [label, isHidden, valueCount]), [["Passport Number", true, 1], ["Father Job", false, 0]]);
    // A deleted field shows nowhere, but its value is still there and comes back.
    assert.equal(await valueOf(lead.id, passport), undefined);
    await ok("admin", "POST", `${FIELDS}/lead/fields/${passport.id}/restore`);
    assert.equal(await valueOf(lead.id, passport), "P-1");
    assert.deepEqual((await logs({ action: { startsWith: "custom_field." }, recordId: passport.id })).map(({ action, actorUserId }) => [action, actorUserId === users.admin.id]),
      [["custom_field.added", true], ["custom_field.changed", true], ["custom_field.hidden", true], ["custom_field.restored", true]]);
    const [, changed] = await logs({ recordId: passport.id });
    assert.deepEqual([changed.metadata.oldValue, changed.metadata.newValue], [{ label: "Passport No.", hint: null }, { label: "Passport Number", hint: "As printed" }]);
    await remove("lead", other);
    assert.equal((await formOf("lead")).fields.some(({ id }) => id === other.id), false);
  });

  await t.test("every type saves only values that fit, and an emptied field leaves nothing behind", async () => {
    const [name, score, day, city, hostel] = [
      await add("lead", "Nick Name"), await add("lead", "Mock Score", "NUMBER"), await add("lead", "Visit Date", "DATE"),
      await add("lead", "Hostel City", "DROPDOWN", { options: [{ label: "Kazan" }, { label: "Samara" }] }), await add("lead", "Needs Hostel", "CHECKBOX"),
    ];
    const [kazan, samara] = city.options;
    const lead = await create({ customFields: { [name.id]: "  Ashu ", [score.id]: "0012.50", [day.id]: "2027-02-28", [city.id]: kazan!.id, [hostel.id]: "NO" } });
    const shown = async () => Object.fromEntries((await open(lead.id)).customFields.map(({ label, value }: Field) => [label, value]));
    assert.deepEqual(await shown(), { "Passport Number": null, "Nick Name": "Ashu", "Mock Score": "12.5", "Visit Date": "2027-02-28", "Hostel City": kazan!.id, "Needs Hostel": "NO" });
    const save = (customFields: object) => call("admin", "PATCH", `${LEADS}/${lead.id}`, { course: "MBBS", customFields });
    for (const wrong of [{ [score.id]: "12a" }, { [score.id]: "1e5" }, { [day.id]: "2027-02-30" }, { [city.id]: "Kazan" }, { [hostel.id]: "MAYBE" }, { [name.id]: "x".repeat(501) }, { [name.id]: 5 }, [], "text", null])
      assert.equal((await save(wrong as object)).status, 400, JSON.stringify(wrong));
    for (const unknown of [{ nothing: "A" }, { [(await formOf("application")).fields[0]!.id]: "A" }]) assert.equal((await save(unknown)).status, 409);
    // A field that is not sent stays. An emptied one loses its row.
    assert.equal((await save({ [score.id]: "-3", [name.id]: " ", [hostel.id]: null })).status, 200);
    assert.deepEqual(await shown(), { "Passport Number": null, "Nick Name": null, "Mock Score": "-3", "Visit Date": "2027-02-28", "Hostel City": kazan!.id, "Needs Hostel": null });
    assert.equal((await rows({ leadId: lead.id })).length, 3);
    // The extra fields alone are a change too.
    await ok("admin", "PATCH", `${LEADS}/${lead.id}`, { customFields: { [name.id]: "SECRET-NAME" } });
    const saved = await logs({ action: "custom_field.values_saved", recordId: lead.id });
    assert.deepEqual(saved.at(-1).metadata, { fields: [{ id: name.id, label: "Nick Name", change: "filled" }] });
    assert.equal(saved.at(-1).actorUserId, users.admin.id);
    assert.equal(JSON.stringify(await logs({})).includes("SECRET-NAME"), false);
    // Saving the same again is not a change.
    await ok("admin", "PATCH", `${LEADS}/${lead.id}`, { customFields: { [name.id]: "SECRET-NAME" } });
    assert.equal((await logs({ action: "custom_field.values_saved", recordId: lead.id })).length, saved.length);

    // A used option can only be switched off. The lead keeps it, and nobody can choose it again.
    const version = async () => (await formOf("lead")).fields.find(({ id }) => id === city.id)!.version;
    const keep = ({ id, label }: { id: string; label: string }, isActive = true) => ({ id, label, isActive });
    await refused(409, "admin", "PATCH", `${FIELDS}/lead/fields/${city.id}`, { options: [keep(samara!)], version: await version() });
    await refused(409, "admin", "PATCH", `${FIELDS}/lead/fields/${city.id}`, { options: [keep(samara!), keep(kazan!)], version: "old" });
    await refused(400, "admin", "PATCH", `${FIELDS}/lead/fields/${city.id}`, { options: [keep(samara!, false), keep(kazan!, false)], version: await version() });
    const changed = (await change("lead", city, { options: [{ label: "Moscow" }, keep(samara!), keep({ ...kazan!, label: "Kazan City" }, false)], version: await version() })).fields.find(({ id }: Field) => id === city.id);
    assert.deepEqual(changed.options.map(({ label, isActive, isUsed }: any) => [label, isActive, isUsed]), [["Moscow", true, false], ["Samara", true, false], ["Kazan City", false, true]]);
    assert.equal((await save({ [city.id]: kazan!.id })).status, 200);
    await refused(400, "admin", "POST", LEADS, body({ customFields: { [city.id]: kazan!.id } }));
    await change("lead", city, { options: [keep(samara!), keep({ ...kazan!, label: "Kazan City" }, false)], version: await version() });
  });

  await t.test("the order is saved for everyone, and a list that is out of date is refused", async () => {
    const shown = (await formOf("lead")).fields.map(({ id }) => id), turned = [...shown].reverse();
    await ok("admin", "PUT", `${FIELDS}/lead/order`, { fieldIds: turned });
    assert.deepEqual((await ok("admin", "GET", `${LEADS}/form-options`)).customFields.map(({ id }: Field) => id), turned);
    for (const fieldIds of [shown.slice(1), [...shown.slice(1), "unknown"]]) await refused(409, "admin", "PUT", `${FIELDS}/lead/order`, { fieldIds });
    await refused(400, "admin", "PUT", `${FIELDS}/lead/order`, { fieldIds: [shown[0], shown[0]] });
    assert.deepEqual((await logs({ action: "custom_field.reordered" })).length, 1);
  });

  await t.test("a required field stops only the Save of the lead form, never calls, bulk changes, assignment, import or website leads", async () => {
    const old = await create(), untouched = await create();
    const required = await add("lead", "Guardian", "TEXT", { isRequired: true }), must = { [required.id]: "Uncle" };
    const view = (await formOf("lead")), field = view.fields.find(({ id }) => id === required.id)!;
    assert.deepEqual([field.emptyCount, field.valueCount], [view.recordCount, 0]);
    // The form: creating and editing.
    assert.match(await refused(400, "admin", "POST", LEADS, body()), /Guardian/);
    await refused(400, "admin", "POST", LEADS, body({ customFields: { [required.id]: "  " } }));
    const filled = await create({ customFields: must });
    await refused(400, "admin", "PATCH", `${LEADS}/${old.id}`, { course: "BDS", customFields: {} });
    assert.equal((await open(old.id)).course, null);
    await refused(400, "admin", "PATCH", `${LEADS}/${filled.id}`, { customFields: { [required.id]: "" } });
    // A refused lead is not half saved.
    const number = phone();
    await refused(400, "admin", "POST", LEADS, body({ phone: number }));
    assert.equal(await inOrg(orgA, (tx) => tx.lead.count({ where: { organizationId: orgA, phone: { contains: number } } })), 0);

    // Everything else on a lead that does not have the field.
    const id = untouched.id;
    await ok("admin", "PATCH", `${LEADS}/bulk/assign`, { leadIds: [id, old.id], assignedToId: users.counsellor.id });
    await ok("admin", "PATCH", `${LEADS}/bulk/status`, { leadIds: [id, old.id], status: "CONTACTED" });
    const followUp = await ok("admin", "POST", `${LEADS}/${id}/follow-ups`, { type: "CALL", scheduledAt: soon() });
    await ok("admin", "PATCH", `${LEADS}/${id}/follow-ups/${followUp.id}`, { action: "COMPLETE", callOutcome: "CALL_PICKUP", leadResponse: "INTERESTED" });
    await ok("admin", "POST", `${LEADS}/${id}/reminders`, { date: istDay(new Date(Date.now() + 86_400_000)), time: "10:00" });
    const second = await ok("admin", "POST", `${LEADS}/${id}/follow-ups`, { type: "CALL", scheduledAt: soon() });
    await ok("admin", "PATCH", `${LEADS}/${id}/follow-ups/${second.id}`, { action: "RESCHEDULE", scheduledAt: new Date(Date.now() + 7_200_000).toISOString() });
    // A change that does not come from the form sends no extra fields.
    await ok("admin", "PATCH", `${LEADS}/${id}`, { status: "QUALIFIED" });
    await ok("admin", "PATCH", `${LEADS}/${id}`, { status: "LOST", lostReason: "Other college" });
    const view2 = await open(id);
    assert.deepEqual([view2.status, view2.assignedTo.id, view2.customFields.find((item: Field) => item.id === required.id).value], ["LOST", users.counsellor.id, null]);
    const job = await importCsv([`Import A,${phone()},Youtube Ishita`, `Import B,${phone()},Youtube Ishita`]);
    assert.deepEqual([job.failedRows ?? 0, await inOrg(orgA, (tx) => tx.lead.count({ where: { organizationId: orgA, name: { startsWith: "Import " } } }))], [0, 2], JSON.stringify(job));
    const actor = { organizationId: orgA, userId: users.admin.id, workspaceType: "INTERNAL", scope: "ALL" } as const;
    const website = await inOrg(orgA, (tx) => createIntegrationLeadInTransaction(tx, actor, { name: "Form", phone: phone(), source: "WEBSITE", purpose: "DEMO_REQUEST", status: "NEW" }));
    assert.ok(website.id);

    // Filling it in opens the form again, and changing it to optional does so for every lead.
    await ok("admin", "PATCH", `${LEADS}/${old.id}`, { course: "BDS", customFields: must });
    await change("lead", required, { isRequired: false });
    await ok("admin", "PATCH", `${LEADS}/${website.id}`, { course: "BDS", customFields: {} });
    await create();
  });

  await t.test("staff fill in the fields with their lead permissions only, and never for leads out of their reach", async () => {
    const field = (await formOf("lead")).fields.find(({ label }) => label === "Nick Name")!, customFields = { [field.id]: "By counsellor" };
    const assigned = await create(), foreign = await create();
    await ok("admin", "PATCH", `${LEADS}/bulk/assign`, { leadIds: [assigned.id], assignedToId: users.counsellor.id });
    await refused(403, "counsellor", "PATCH", `${LEADS}/${assigned.id}`, { customFields });
    await inOrg(orgA, (tx) => tx.roleGrant.createMany({ data: ["leads:read", "leads:update"].map((permission) => ({ id: randomUUID(), organizationId: orgA, role: "COUNSELLOR", permission, scope: "SELF" })) }));
    await ok("counsellor", "PATCH", `${LEADS}/${assigned.id}`, { customFields });
    assert.equal(await valueOf(assigned.id, field), "By counsellor");
    assert.ok((await ok("counsellor", "GET", `${LEADS}/form-options`)).customFields.length);
    await refused(404, "counsellor", "PATCH", `${LEADS}/${foreign.id}`, { customFields });
    await refused(404, "foreignAdmin", "PATCH", `${LEADS}/${foreign.id}`, { customFields });
    assert.equal(await valueOf(foreign.id, field), null);
    // Another workspace cannot use these fields on its own leads.
    const own = await create({}, "foreignAdmin");
    await refused(409, "foreignAdmin", "PATCH", `${LEADS}/${own.id}`, { customFields });
  });

  await t.test("a SAAS workspace with every permission can neither save nor see the fields", async () => {
    const field = (await formOf("lead")).fields.find(({ label }) => label === "Nick Name")!, customFields = { [field.id]: "SAAS" };
    const lead = await create({ customFields: { [field.id]: "Inside" } }), before = (await rows({})).length, count = () => inOrg(orgA, (tx) => tx.lead.count({ where: { organizationId: orgA } }));
    const leads = await count();
    await refused(400, "admin", "POST", LEADS, body({ customFields }), SAAS);
    await refused(400, "admin", "PATCH", `${LEADS}/${lead.id}`, { course: "BDS", customFields }, SAAS);
    await refused(403, "admin", "GET", `${LEADS}/form-options`, undefined, SAAS);
    assert.deepEqual([(await rows({})).length, await count(), await valueOf(lead.id, field)], [before, leads, "Inside"]);
    assert.equal("customFields" in (await open(lead.id, SAAS)), false);
    // A required field does not exist for it either.
    await change("lead", field, { isRequired: true });
    await ok("admin", "POST", LEADS, body(), SAAS);
    await ok("admin", "PATCH", `${LEADS}/${lead.id}`, { course: "BDS" }, SAAS);
    await change("lead", field, { isRequired: false });
  });

  await t.test("a form has at most 30 shown fields. Deleted ones do not count, and restoring needs room", async () => {
    const field = (await formOf("lead")).fields.find(({ label }) => label === "Nick Name")!;
    await remove("lead", field);
    const fill = MAX_CUSTOM_FIELDS - (await formOf("lead")).fields.filter(({ isHidden }) => !isHidden).length;
    for (let index = 0; index < fill; index += 1) await add("lead", `Filler ${index}`);
    await refused(409, "admin", "POST", `${FIELDS}/lead/fields`, { label: "One More", type: "TEXT" });
    await refused(409, "admin", "POST", `${FIELDS}/lead/fields/${field.id}/restore`);
    await remove("lead", (await formOf("lead")).fields.find(({ label }) => label === "Filler 0")!);
    await ok("admin", "POST", `${FIELDS}/lead/fields/${field.id}/restore`);
    // Two people adding the same name at once: one of them is told.
    for (const label of ["Filler 1", "Filler 2"]) await remove("lead", (await formOf("lead")).fields.find((item) => item.label === label)!);
    const both = await Promise.all(["Same Name", "same name"].map((label) => call("admin", "POST", `${FIELDS}/lead/fields`, { label, type: "TEXT" })));
    assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409]);
  });
});

import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { CONFIGURATION_PERMISSIONS, DROPDOWNS } from "@crm/shared";
import { allow, call as moduleCall, inOrg, orgA, orgB, students, users, type Who } from "../consultancy/consultancy-test-setup.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { dropdownRouter }, { crmLeadRouter, crmFollowUpRouter }, { batchRouter }, { seedAdmissionLookups }, { seedLeadSources }, { createIntegrationLeadInTransaction }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("../dropdowns/routes.js"),
  import("./crm-routes.js"),
  import("../batches/routes.js"),
  import("../admissions/lookup-seed.js"),
  import("./source-seed.js"),
  import("./service.js"),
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
app.use("/api/organization/batches", batchRouter);
app.use("/api/crm/leads", crmLeadRouter);
app.use("/api/crm/follow-ups", crmFollowUpRouter);
app.use(errorHandler);
const server = app.listen(0).unref();
const address = server.address();
assert.ok(address && typeof address !== "string");
after(() => new Promise((resolve) => server.close(resolve)));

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
  return result.json;
};
const DROP = "/organization/dropdowns", LEADS = "/crm/leads";
type Option = { id: string; code: string; label: string };
const list = async (key: string): Promise<Option[]> => (await ok("admin", "GET", DROP)).find((item: any) => item.key === key).options;
const add = async (key: string, label: string, worksLike: string, who: Who = "admin"): Promise<Option> =>
  (await ok(who, "POST", `${DROP}/${key}/options`, { label, worksLike })).options.find((option: any) => option.label === label);
const find = async (key: string, code: string) => (await list(key)).find((option) => option.code === code)!;
const turn = (key: string, { id }: { id: string }, isActive: boolean) => ok("admin", "PUT", `${DROP}/${key}/options/${id}/status`, { isActive });
const rename = (key: string, { id }: { id: string }, label: string) => ok("admin", "PATCH", `${DROP}/${key}/options/${id}`, { label });

const phone = () => `9${String(randomInt(1_000_000_000)).padStart(9, "0")}`;
const create = (body: object = {}, who: Who = "admin") => ok(who, "POST", LEADS, { name: "Asha", phone: phone(), source: "MANUAL", purpose: "COURSE_ENQUIRY", ...body });
const createAssigned = async () => {
  const lead = await create();
  await ok("admin", "PATCH", `${LEADS}/bulk/assign`, { leadIds: [lead.id], assignedToId: users.counsellor.id });
  return lead;
};
const open = (id: string) => ok("admin", "GET", `${LEADS}/${id}`);
const patch = (id: string, body: object, who: Who = "admin") => ok(who, "PATCH", `${LEADS}/${id}`, body);
const stored = (id: string) => inOrg<any>(orgA, (tx) => tx.lead.findUniqueOrThrow({ where: { id } }));
const history = (id: string, type: string) => inOrg<any[]>(orgA, async (tx) => (await tx.leadActivity.findMany({ where: { leadId: id, type }, orderBy: { createdAt: "asc" } })).map(({ metadata }: any) => metadata));
const found = async (query: string): Promise<string[]> => (await ok("admin", "GET", `${LEADS}?limit=100&${query}`)).map(({ id }: any) => id);
const soon = () => new Date(Date.now() + 3_600_000).toISOString();

const importCsv = async (rows: string[][]) => {
  const form = new FormData();
  form.append("file", new Blob([["Name,Phone,Source", ...rows.map((row) => row.join(","))].join("\n")], { type: "text/csv" }), "leads.csv");
  const { jobId } = await ok("admin", "POST", `${LEADS}/import/analyze`, form);
  await ok("admin", "PUT", `${LEADS}/import/drafts/${jobId}/mapping`, { mapping: Object.fromEntries(["name", "phone", "source"].map((field, column) => [field, { column, match: "name" }])) });
  await ok("admin", "POST", `${LEADS}/import/drafts/${jobId}/confirm`);
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const job = await ok("admin", "GET", `${LEADS}/import/jobs/${jobId}`);
    if (job.finishedAt) return job;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The import did not finish");
};

test("options of the lead dropdowns", async (t) => {
  t.after(async () => {
    for (const organizationId of [orgA, orgB])
      await inOrg(organizationId, async (tx) => {
        const where = { organizationId };
        await tx.leadImportRow.deleteMany({ where: { job: where } });
        for (const model of ["leadClashAttempt", "leadActivity", "leadAssignment", "leadFollowUp", "notification"]) await tx[model].deleteMany({ where });
        await tx.collegeApplication.deleteMany({ where });
        for (const model of ["payment", "student", "lead", "leadImportJob"]) await tx[model].deleteMany({ where });
      });
  });
  for (const [organizationId, admin] of [[orgA, users.admin], [orgB, users.foreignAdmin]] as const)
    await inOrg(organizationId, async (tx) => {
      await seedAdmissionLookups(tx, organizationId);
      await seedLeadSources(tx, organizationId);
      await tx.roleGrant.createMany({ data: [...CONFIGURATION_PERMISSIONS, "leads:read", "leads:create", "leads:update", "leads:assign", "leads:mark-lost", "leads:import", "leads:export", "reports:read", "batches:read"]
        .map((permission) => ({ id: randomUUID(), organizationId, role: admin.role, permission, scope: "ALL" })), skipDuplicates: true });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const { familyId } = await tx.refreshToken.findFirstOrThrow({ where: { userId: member.id }, select: { familyId: true } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
    });

  await t.test("the forms get every option in its order, and only who may read leads gets them", async () => {
    const options = await ok("admin", "GET", `${LEADS}/form-options`);
    for (const [name, key] of [["statuses", "lead-status"], ["purposes", "lead-purpose"], ["followUpTypes", "follow-up-type"], ["callResults", "call-result"], ["responses", "lead-response"]] as const)
      assert.deepEqual(options[name], Object.entries(DROPDOWNS[key].options).map(([code, label]) => ({ code, label, isActive: true, ...((DROPDOWNS[key].automatic as readonly string[]).includes(code) ? { isAutomatic: true } : {}) })), name);
    // The source of the shared setup is an older one with its own code. It counts as Other, as it did before.
    assert.deepEqual(options.sources.filter(({ code }: Option) => code !== "YT"), Object.entries(DROPDOWNS["lead-source"].options).map(([code, label]) => ({ code, label, isActive: true })));
    assert.equal(options.sources.find(({ code }: Option) => code === "YT").worksLike, "OTHER");
    for (const who of ["accounts", "officer", "student"] as const) await refused(403, who, "GET", `${LEADS}/form-options`);
    await refused(403, "admin", "GET", `${LEADS}/form-options`, undefined, { "x-test-workspace": "SAAS" });
  });

  await t.test("a lead with built-in options has no new field and saves nothing new", async () => {
    const lead = await create({ source: "ADS", purpose: "ADMISSION" });
    for (const view of [lead, (await ok("admin", "GET", `${LEADS}?id=${lead.id}`))[0], await open(lead.id), await patch(lead.id, { status: "CONTACTED", source: "META_ADS", purpose: "DEMO_REQUEST" })])
      for (const field of ["statusOption", "sourceOption", "purposeOption"]) assert.equal(field in view, false, field);
    const row = await stored(lead.id);
    assert.deepEqual([row.lifecycleStatus, row.source, row.purpose, row.statusOptionId, row.purposeOptionId, row.sourceId], ["CONTACTED", "META_ADS", "DEMO_REQUEST", null, null, null]);
    assert.deepEqual(await history(lead.id, "STATUS_CHANGED"), [{ before: "NEW", after: "CONTACTED" }]);
  });

  await t.test("an added option is saved beside the built-in one, shown, found, counted and exported", async () => {
    const [hot, walkIn, visit] = [await add("lead-status", "Very Hot", "QUALIFIED"), await add("lead-source", "Walk-in", "REFERRAL"), await add("lead-purpose", "Campus Visit", "ADMISSION")];
    const before = await ok("admin", "GET", `${LEADS}/dashboard`);
    const lead = await create({ source: "REFERRAL", sourceOption: walkIn.code, purpose: "ADMISSION", purposeOption: visit.code });
    assert.deepEqual([lead.source, lead.sourceOption, lead.purpose, lead.purposeOption], ["REFERRAL", { code: walkIn.code, label: "Walk-in" }, "ADMISSION", { code: visit.code, label: "Campus Visit" }]);
    const updated = await patch(lead.id, { status: "QUALIFIED", statusOption: hot.code });
    assert.deepEqual([updated.status, updated.statusOption], ["QUALIFIED", { code: hot.code, label: "Very Hot" }]);
    assert.deepEqual(await history(lead.id, "STATUS_CHANGED"), [{ before: "NEW", after: "QUALIFIED", afterOption: "Very Hot" }]);

    const plain = await create({ source: "REFERRAL" });
    await patch(plain.id, { status: "QUALIFIED" });
    // The built-in option finds both. The added one finds only its own lead.
    for (const query of ["status=QUALIFIED", "source=REFERRAL", "view=INTERESTED", "view=REFERRAL"]) for (const { id } of [lead, plain]) assert.ok((await found(query)).includes(id), query);
    for (const query of [`statusOption=${hot.code}`, `sourceOption=${walkIn.code}`]) assert.deepEqual(await found(query), [lead.id]);
    const after = await ok("admin", "GET", `${LEADS}/dashboard`);
    const count = (dashboard: any, group: string, field: string, value: string) => dashboard[group].find((row: any) => row[field] === value)?.count ?? 0;
    assert.equal(count(after, "byStatus", "status", "QUALIFIED") - count(before, "byStatus", "status", "QUALIFIED"), 2);
    assert.equal(count(after, "bySource", "source", "REFERRAL") - count(before, "bySource", "source", "REFERRAL"), 2);
    assert.equal(after.byStatus.length, 8);

    const row = (await ok("admin", "GET", `${LEADS}/report?search=${lead.phone}`)).items[0];
    assert.deepEqual([row.source, row.status, row.leadStatus, row.statusOption], ["Walk-in", "FOLLOW_UP", "QUALIFIED", { code: hot.code, label: "Very Hot" }]);
    assert.ok((await ok("admin", "GET", `${LEADS}/report/options`)).sources.some(({ name }: any) => name === "Walk-in"));
    // The leads CSV keeps its columns and its built-in codes.
    const csv = (await call("admin", "GET", `${LEADS}/export?search=${lead.phone}`)).text.split("\r\n");
    assert.equal(csv[0], '"name","phone","email","source","purpose","course","status","campaign","assignedToId","createdAt","nextFollowUpAt"');
    assert.ok(csv[1]!.includes('"REFERRAL","ADMISSION","","QUALIFIED"'), csv[1]);
  });

  await t.test("only an existing option that works like the sent value is accepted", async () => {
    const lead = await create();
    const [hot, walkIn, visit] = [(await list("lead-status")).at(-1)!, (await list("lead-source")).find(({ label }) => label === "Walk-in")!, (await list("lead-purpose")).at(-1)!];
    const foreign = await add("lead-status", "Foreign", "QUALIFIED", "foreignAdmin");
    for (const body of [
      { status: "CONTACTED", statusOption: hot.code }, { status: "QUALIFIED", statusOption: "CUSTOM_0000000000000000" }, { status: "QUALIFIED", statusOption: "QUALIFIED" },
      { status: "QUALIFIED", statusOption: foreign.code }, { status: "QUALIFIED", statusOption: visit.code }, { status: "QUALIFIED", statusOption: "toString" },
      { statusOption: hot.code }, { sourceOption: null }, { source: "ADS", sourceOption: walkIn.code }, { purpose: "OTHER", purposeNote: "x", purposeOption: visit.code },
      { status: "INVALID" }, { status: hot.code }, { statusOptionId: hot.id },
    ]) assert.equal((await refused(400, "admin", "PATCH", `${LEADS}/${lead.id}`, body)).code, "VALIDATION_ERROR");
    await refused(400, "admin", "POST", LEADS, { name: "B", phone: phone(), source: "MANUAL", purpose: "ADMISSION", purposeOption: "CUSTOM_0000000000000000" });
    // Only INTERNAL workspaces have added options.
    await refused(400, "admin", "PATCH", `${LEADS}/${lead.id}`, { status: "QUALIFIED", statusOption: hot.code }, { "x-test-workspace": "SAAS" });
    const row = await stored(lead.id);
    assert.deepEqual([row.lifecycleStatus, row.statusOptionId, row.sourceId, row.purposeOptionId], ["NEW", null, null, null]);
  });

  await t.test("an option that works like Lost or Other follows the same rules", async () => {
    const [elsewhere, event] = [await add("lead-status", "Joined Elsewhere", "LOST"), await add("lead-purpose", "School Event", "OTHER")];
    const lead = await createAssigned();
    const lost = { status: "LOST", statusOption: elsewhere.code };
    await refused(400, "admin", "PATCH", `${LEADS}/${lead.id}`, lost);
    // Without the permission to mark a lead as lost, the added option is refused too.
    await allow("counsellor", ["leads:read", "leads:update"]);
    await patch(lead.id, { name: "Counsellor may edit" }, "counsellor");
    await refused(403, "counsellor", "PATCH", `${LEADS}/${lead.id}`, { ...lost, lostReason: "Took another college" });
    await patch(lead.id, { ...lost, lostReason: "Took another college" });
    const view = await open(lead.id);
    assert.deepEqual([view.status, view.statusOption.label, view.lostReason, Boolean(view.lostAt)], ["LOST", "Joined Elsewhere", "Took another college", true]);
    assert.deepEqual((await history(lead.id, "MARKED_LOST"))[0], { before: "NEW", after: "LOST", afterOption: "Joined Elsewhere", lostReason: "Took another college" });
    assert.ok((await found("view=NOT_INTERESTED")).includes(lead.id));
    await refused(409, "admin", "POST", `${LEADS}/${lead.id}/follow-ups`, { type: "CALL", scheduledAt: soon() });
    // Lost needs a reason for each lead, so it stays refused for many leads at once.
    await refused(400, "admin", "PATCH", `${LEADS}/bulk/status`, { leadIds: [lead.id], ...lost });
    await patch(lead.id, { status: "NEW", statusOption: null });
    const reopened = await stored(lead.id);
    assert.deepEqual([reopened.lifecycleStatus, reopened.statusOptionId, reopened.lostAt, reopened.lostReason], ["NEW", null, null, null]);

    await refused(400, "admin", "PATCH", `${LEADS}/${lead.id}`, { purpose: "OTHER", purposeOption: event.code });
    assert.equal((await patch(lead.id, { purpose: "OTHER", purposeOption: event.code, purposeNote: "Science fair" })).purposeOption.label, "School Event");
  });

  await t.test("a call result keeps an added status, or removes it with the built-in one", async () => {
    const hot = (await list("lead-status")).find(({ label }) => label === "Very Hot")!;
    const lead = await createAssigned();
    await patch(lead.id, { status: "QUALIFIED", statusOption: hot.code });
    const complete = async (body: object) => {
      const { id } = await ok("admin", "POST", `${LEADS}/${lead.id}/follow-ups`, { type: "CALL", scheduledAt: soon() });
      await ok("admin", "PATCH", `${LEADS}/${lead.id}/follow-ups/${id}`, { action: "COMPLETE", ...body });
      const view = await open(lead.id);
      return [view.status, view.statusOption?.label];
    };
    // An unanswered call says nothing new about an interested lead.
    assert.deepEqual(await complete({ callOutcome: "SWITCH_OFF" }), ["QUALIFIED", "Very Hot"]);
    assert.deepEqual(await complete({ callOutcome: "CALL_PICKUP", leadResponse: "INTERESTED" }), ["QUALIFIED", "Very Hot"]);
    assert.deepEqual(await complete({ callOutcome: "CALL_PICKUP", leadResponse: "NOT_SURE" }), ["NOT_SURE", undefined]);
    assert.equal((await stored(lead.id)).statusOptionId, null);
  });

  await t.test("many leads get an added status together", async () => {
    const hot = (await list("lead-status")).find(({ label }) => label === "Very Hot")!;
    const leadIds = [(await create()).id, (await create()).id];
    const set = (body: object) => ok("admin", "PATCH", `${LEADS}/bulk/status`, { leadIds, ...body });
    const now = () => Promise.all(leadIds.map(async (id) => { const { lifecycleStatus, statusOptionId } = await stored(id); return [lifecycleStatus, statusOptionId]; }));
    await set({ status: "QUALIFIED", statusOption: hot.code });
    assert.deepEqual(await now(), [["QUALIFIED", hot.id], ["QUALIFIED", hot.id]]);
    // A screen that does not know added options sends the same built-in status, and changes nothing.
    await set({ status: "QUALIFIED" });
    assert.deepEqual(await now(), [["QUALIFIED", hot.id], ["QUALIFIED", hot.id]]);
    await set({ status: "QUALIFIED", statusOption: null });
    assert.deepEqual(await now(), [["QUALIFIED", null], ["QUALIFIED", null]]);
    await set({ status: "QUALIFIED", statusOption: hot.code });
    await set({ status: "CONTACTED" });
    assert.deepEqual(await now(), [["CONTACTED", null], ["CONTACTED", null]]);
  });

  await t.test("a switched-off option stays on its leads and cannot be chosen again", async () => {
    const [status, source, purpose] = [await add("lead-status", "Old Status", "FOLLOW_UP"), await add("lead-source", "Old Source", "ADS"), await add("lead-purpose", "Old Purpose", "ADMISSION")];
    const chosen = { status: "FOLLOW_UP", statusOption: status.code, source: "ADS", sourceOption: source.code, purpose: "ADMISSION", purposeOption: purpose.code };
    const lead = await create(), other = await create();
    await patch(lead.id, chosen);
    for (const [key, option] of [["lead-status", status], ["lead-source", source], ["lead-purpose", purpose]] as const) await turn(key, option, false);
    const labels = async () => { const view = await open(lead.id); return [view.statusOption?.label, view.sourceOption?.label, view.purposeOption?.label]; };
    assert.deepEqual(await labels(), ["Old Status", "Old Source", "Old Purpose"]);
    // Saving the lead again, from the new form and from a screen that sends only the built-in values.
    await patch(lead.id, { name: "Asha 2", ...chosen });
    await patch(lead.id, { name: "Asha 3", source: "ADS", purpose: "ADMISSION" });
    await patch(lead.id, { name: "Asha 4" });
    assert.deepEqual(await labels(), ["Old Status", "Old Source", "Old Purpose"]);
    for (const body of [{ status: "FOLLOW_UP", statusOption: status.code }, { source: "ADS", sourceOption: source.code }, { purpose: "ADMISSION", purposeOption: purpose.code }])
      await refused(400, "admin", "PATCH", `${LEADS}/${other.id}`, body);
    await refused(400, "admin", "PATCH", `${LEADS}/bulk/status`, { leadIds: [other.id], status: "FOLLOW_UP", statusOption: status.code });
    assert.deepEqual(await found(`statusOption=${status.code}`), [lead.id]);
    // It is used, so it cannot be deleted.
    for (const [key, option] of [["lead-status", status], ["lead-source", source], ["lead-purpose", purpose]] as const)
      assert.equal((await refused(409, "admin", "DELETE", `${DROP}/${key}/options/${option.id}`)).error, "OPTION_IN_USE");
    // Another choice removes it, and then it can be deleted.
    await patch(lead.id, { status: "CONTACTED", source: "MANUAL", purpose: "COURSE_ENQUIRY" });
    assert.deepEqual(await labels(), [undefined, undefined, undefined]);
    assert.equal((await stored(lead.id)).sourceId, null);
    for (const [key, option] of [["lead-status", status], ["lead-source", source], ["lead-purpose", purpose]] as const) await ok("admin", "DELETE", `${DROP}/${key}/options/${option.id}`);
  });

  await t.test("a built-in option that is switched off stays on its leads, and website leads are still saved", async () => {
    const lead = await create({ source: "WEBSITE", purpose: "DEMO_REQUEST" }), other = await create();
    await patch(lead.id, { status: "CONTACTED" });
    const off = [["lead-status", "CONTACTED"], ["lead-source", "WEBSITE"], ["lead-purpose", "DEMO_REQUEST"]] as const;
    for (const [key, code] of off) await turn(key, await find(key, code), false);
    await patch(lead.id, { name: "Same", status: "CONTACTED", source: "WEBSITE", purpose: "DEMO_REQUEST" });
    for (const body of [{ status: "CONTACTED" }, { source: "WEBSITE" }, { purpose: "DEMO_REQUEST" }]) await refused(400, "admin", "PATCH", `${LEADS}/${other.id}`, body);
    await refused(400, "admin", "POST", LEADS, { name: "B", phone: phone(), source: "WEBSITE", purpose: "ADMISSION" });
    const actor = { organizationId: orgA, userId: users.admin.id, workspaceType: "INTERNAL", scope: "ALL" } as const;
    const website = await inOrg(orgA, (tx) => createIntegrationLeadInTransaction(tx, actor, { name: "Form", phone: phone(), source: "WEBSITE", purpose: "DEMO_REQUEST", status: "NEW" }));
    assert.deepEqual([website.source, website.purpose], ["WEBSITE", "DEMO_REQUEST"]);
    for (const [key, code] of off) await turn(key, await find(key, code), true);
  });

  await t.test("a new name shows on old leads and lists, and files with the old name still import", async () => {
    const manual = await create({ source: "META_ADS" });
    await rename("lead-source", await find("lead-source", "META_ADS"), "Facebook Ads");
    assert.equal((await ok("admin", "GET", `${LEADS}/report?search=${manual.phone}`)).items[0].source, "Facebook Ads");
    assert.ok((await ok("admin", "GET", `${LEADS}/report/options`)).sources.some(({ name }: any) => name === "Facebook Ads"));
    const [walkIn, names] = [(await list("lead-source")).find(({ label }) => label === "Walk-in")!, ["Meta Ads", "Facebook Ads", "META_ADS", "Walk-in", "Youtube Ishita"]];
    const phones = names.map(phone);
    const job = await importCsv(names.map((name, i) => [`Import ${i}`, phones[i]!, name]));
    assert.equal(job.errorsTotal ?? 0, 0, JSON.stringify(job));
    const leads = await inOrg<any[]>(orgA, (tx) => tx.lead.findMany({ where: { organizationId: orgA, name: { startsWith: "Import " } }, orderBy: { name: "asc" } }));
    assert.deepEqual(leads.map(({ source }) => source), ["META_ADS", "META_ADS", "META_ADS", "REFERRAL", "OTHER"]);
    assert.equal(leads[3].sourceId, walkIn.id);

    // Batches and Consultancy show the same names. A student without a linked source record gets the name of the general type.
    await inOrg(orgA, async (tx) => {
      const { leadId } = await tx.student.findUniqueOrThrow({ where: { id: students.others } });
      await tx.lead.update({ where: { id: leadId }, data: { source: "META_ADS" } });
    });
    const consultancy = (await moduleCall("admin", "GET", "/students")).json.data;
    const batches = await ok("admin", "GET", "/organization/batches/students/apply");
    for (const [name, rows] of [["consultancy", consultancy], ["batches", batches.items ?? batches]] as const) {
      const sourceOf = (studentId: string) => rows.find((row: any) => row.studentId === studentId)?.source;
      assert.deepEqual([sourceOf(students.mine), sourceOf(students.others)], ["Youtube Ishita", "Facebook Ads"], name);
    }
  });

  await t.test("editing an imported lead leaves its link to a built-in source alone", async () => {
    const [imported] = await inOrg<any[]>(orgA, (tx) => tx.lead.findMany({ where: { organizationId: orgA, name: "Import 0" } }));
    await patch(imported.id, { source: "ADS" });
    assert.deepEqual((({ source, sourceId }) => [source, sourceId])(await stored(imported.id)), ["ADS", imported.sourceId]);
    // An older source with its own code is kept too, also after the general type was changed.
    const [old] = await inOrg<any[]>(orgA, (tx) => tx.lead.findMany({ where: { organizationId: orgA, name: "Import 4" } }));
    await inOrg(orgA, (tx) => tx.lead.update({ where: { id: old.id }, data: { source: "ADS" } }));
    await patch(old.id, { name: "Import 4", source: "ADS", sourceOption: "YT" });
    assert.equal((await stored(old.id)).sourceId, old.sourceId);
    assert.equal((await open(old.id)).sourceOption.code, "YT");
    // Other workspaces see and save an older source as they always did.
    const saas = { "x-test-workspace": "SAAS" }, edited = await call("admin", "PATCH", `${LEADS}/${old.id}`, { source: "MANUAL" }, saas);
    const [one, list] = [await call("admin", "GET", `${LEADS}/${old.id}`, undefined, saas), await call("admin", "GET", LEADS, undefined, saas)];
    assert.deepEqual([edited.status, one.status, list.status], [200, 200, 200]);
    assert.ok(!JSON.stringify([edited.json, one.json, list.json]).includes("sourceOption"));
    assert.deepEqual((({ source, sourceId }) => [source, sourceId])(await stored(old.id)), ["MANUAL", old.sourceId]);
    // Here the chosen source takes its place.
    await patch(old.id, { source: "ADS", sourceOption: null });
    assert.deepEqual((({ source, sourceId }) => [source, sourceId])(await stored(old.id)), ["ADS", null]);
  });
});

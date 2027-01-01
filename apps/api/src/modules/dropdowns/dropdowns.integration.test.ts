import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { CONFIGURATION_PERMISSIONS, DROPDOWN_KEYS, DROPDOWNS } from "@crm/shared";
import { allow, inOrg, orgA, orgB, students, users, type Who } from "../consultancy/consultancy-test-setup.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { dropdownRouter }, { lookupRouter }, { seedAdmissionLookups }, { seedLeadSources }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../lookups/routes.js"),
  import("../admissions/lookup-seed.js"),
  import("../leads/source-seed.js"),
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
app.use("/api/organization/lookups", lookupRouter);
app.use(errorHandler);
// Never keeps the process open, so a failed clean-up shows its error instead of waiting.
const server = app.listen(0).unref();
const address = server.address();
assert.ok(address && typeof address !== "string");

const tokens = new Map<Who, string>();
const call = async (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`http://127.0.0.1:${address.port}/api/organization${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, json: (await response.json().catch(() => null)) as any };
};
const ok = async (...args: Parameters<typeof call>) => {
  const { status, json } = await call(...args);
  assert.ok(status < 300, `${args[1]} ${args[2]} ${status} ${JSON.stringify(json)}`);
  return json.data;
};
const refused = async (status: number, error: string, ...args: Parameters<typeof call>) => {
  const result = await call(...args);
  assert.deepEqual([result.status, result.json.error], [status, error], `${args[1]} ${args[2]} ${JSON.stringify(result.json)}`);
  return result.json.message as string;
};
const dropdown = async (key: string) => (await ok("admin", "GET", "/dropdowns")).find((item: any) => item.key === key);
const optionOf = (list: any, name: string) => list.options.find(({ label, code }: any) => label === name || code === name);
const audits = (recordId: string) =>
  inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, recordId }, orderBy: { createdAt: "asc" }, select: { action: true, recordType: true, actorUserId: true, metadata: true } }));

test("the workspaces get their options and the administrator the permissions", async () => {
  for (const [organizationId, admin] of [[orgA, users.admin], [orgB, users.foreignAdmin]] as const)
    await inOrg(organizationId, async (tx) => {
      await seedAdmissionLookups(tx, organizationId);
      await seedLeadSources(tx, organizationId);
      await tx.roleGrant.createMany({
        data: [...CONFIGURATION_PERMISSIONS, "lookups:read", "lookups:manage"].map((permission) => ({ id: randomUUID(), organizationId, role: admin.role, permission, scope: "ALL" })),
      });
      // For own team only, which is not enough for options of the whole organization.
      await tx.roleGrant.create({ data: { id: randomUUID(), organizationId, role: "ACCOUNTS", permission: "dropdowns:view", scope: "TEAM" } });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const { familyId } = await tx.refreshToken.findFirstOrThrow({ where: { userId: member.id }, select: { familyId: true } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
    });
  await allow("officer", ["dropdowns:view"]);
  await allow("student", ["dropdowns:view"]);
});
after(() => new Promise((resolve) => server.close(resolve)));

test("the list holds every dropdown with the options of today, in form order", async () => {
  const lists = await ok("admin", "GET", "/dropdowns");
  assert.deepEqual(lists.map(({ key }: any) => key), DROPDOWN_KEYS);
  for (const key of ["lead-status", "lead-source", "lead-purpose", "payment-mode", "follow-up-type", "call-result", "lead-response"] as const) {
    const list = lists.find((item: any) => item.key === key);
    assert.deepEqual(list.options.filter(({ isBuiltIn }: any) => isBuiltIn).map(({ code, label }: any) => [code, label]), Object.entries(DROPDOWNS[key].options), key);
  }
  const statuses = lists.find(({ key }: any) => key === "lead-status");
  assert.deepEqual([optionOf(statuses, "NEW").isSystem, optionOf(statuses, "CONTACTED").isSystem, optionOf(statuses, "INVALID").isAutomatic], [true, false, true]);
});

test("only a person with the permission for the whole organization gets in", async () => {
  const { id } = optionOf(await dropdown("exam-mode"), "ONLINE");
  const routes = [
    ["dropdowns:view", "GET", "/dropdowns", undefined],
    ["dropdowns:add", "POST", "/dropdowns/exam-mode/options", { label: "Hybrid A" }],
    ["dropdowns:edit", "PATCH", `/dropdowns/exam-mode/options/${id}`, { label: "Online" }],
    ["dropdowns:edit", "PUT", `/dropdowns/exam-mode/options/${id}/status`, { isActive: true }],
    ["dropdowns:edit", "PUT", "/dropdowns/exam-mode/order", { optionIds: [id] }],
    ["dropdowns:delete", "DELETE", `/dropdowns/exam-mode/options/${id}`, undefined],
  ] as const;
  for (const [, method, path, body] of routes) {
    for (const who of ["counsellor", "accounts", "officer", "student"] as const) await refused(403, "FORBIDDEN", who, method, path, body);
    await refused(403, "FORBIDDEN", "admin", method, path, body, { "x-test-workspace": "SAAS" });
  }
  // Each permission opens its own actions and nothing else.
  await allow("counsellor", ["dropdowns:view"]);
  await ok("counsellor", "GET", "/dropdowns");
  for (const [permission, method, path, body] of routes) if (permission !== "dropdowns:view") await refused(403, "FORBIDDEN", "counsellor", method, path, body);
  await allow("counsellor", ["dropdowns:add"]);
  await ok("counsellor", "POST", "/dropdowns/exam-mode/options", { label: "Hybrid A" });
  await refused(403, "FORBIDDEN", "counsellor", "PATCH", `/dropdowns/exam-mode/options/${id}`, { label: "Live" });
});

test("another organization's options stay out of reach", async () => {
  const { id } = optionOf(await dropdown("exam-mode"), "ONLINE");
  await refused(404, "NOT_FOUND", "foreignAdmin", "PATCH", `/dropdowns/exam-mode/options/${id}`, { label: "Taken over" });
  await refused(404, "NOT_FOUND", "foreignAdmin", "PUT", `/dropdowns/exam-mode/options/${id}/status`, { isActive: false });
  await refused(404, "NOT_FOUND", "foreignAdmin", "DELETE", `/dropdowns/exam-mode/options/${id}`);
  await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/exam-mode/options", { label: "Phone", organizationId: orgB });
  assert.equal(optionOf(await dropdown("exam-mode"), "ONLINE").label, "Online");
  // An option is found only in its own dropdown.
  await refused(404, "NOT_FOUND", "admin", "PATCH", `/dropdowns/exam-type/options/${id}`, { label: "Wrong list" });
  await refused(404, "NOT_FOUND", "admin", "POST", "/dropdowns/nothing/options", { label: "X" });
});

test("names cannot be empty or repeated", async () => {
  for (const label of ["", "   ", "--", "x".repeat(101), 5]) await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/lead-source/options", { label, worksLike: "ADS" });
  // The same name in other letters or signs, and the code of another option, which CSV import also accepts.
  for (const label of ["Meta Ads", "  meta   ads ", "META-ADS", "meta_ads"]) await refused(409, "DUPLICATE_NAME", "admin", "POST", "/dropdowns/lead-source/options", { label, worksLike: "ADS" });
  const list = await ok("admin", "POST", "/dropdowns/lead-source/options", { label: "  Education   Fair ", worksLike: "OTHER" });
  const fair = optionOf(list, "Education Fair");
  assert.match(fair.code, /^CUSTOM_[0-9A-F]{16}$/);
  assert.deepEqual([fair.worksLike, fair.isBuiltIn, fair.isActive, list.options.at(-1).id], ["OTHER", false, true, fair.id]);
  await refused(409, "DUPLICATE_NAME", "admin", "PATCH", `/dropdowns/lead-source/options/${fair.id}`, { label: "whatsapp" });
  // A name that is switched off is still taken.
  await ok("admin", "PUT", `/dropdowns/lead-source/options/${fair.id}/status`, { isActive: false });
  assert.match(await refused(409, "DUPLICATE_NAME", "admin", "POST", "/dropdowns/lead-source/options", { label: "education fair", worksLike: "OTHER" }), /switched off/);
  // Other scripts are names too.
  const hindi = await ok("admin", "POST", "/dropdowns/exam-mode/options", { label: "ऑनलाइन" });
  assert.ok(optionOf(hindi, "ऑनलाइन"));
  const results = await Promise.all([1, 2].map(() => call("admin", "POST", "/dropdowns/exam-type/options", { label: "Viva" })));
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
});

test("an added status, source, purpose or payment mode must work like a built-in option", async () => {
  await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/lead-status/options", { label: "Hot Prospect" });
  await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/lead-status/options", { label: "Hot Prospect", worksLike: "NOTHING" });
  await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/lead-status/options", { label: "Hot Prospect", worksLike: "toString" });
  await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/lead-status/options", { label: "Hot Prospect", worksLike: "INVALID" });
  const { code } = optionOf(await ok("admin", "POST", "/dropdowns/lead-status/options", { label: "Hot Prospect", worksLike: "QUALIFIED" }), "Hot Prospect");
  await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/lead-status/options", { label: "Hotter", worksLike: code });
  await refused(400, "VALIDATION_ERROR", "admin", "POST", "/dropdowns/exam-mode/options", { label: "Phone", worksLike: "ONLINE" });
  await refused(409, "FIXED_LIST", "admin", "POST", "/dropdowns/call-result/options", { label: "Busy" });
});

test("a system option can be renamed and moved, but not switched off or deleted", async () => {
  const cash = optionOf(await dropdown("payment-mode"), "CASH");
  await refused(409, "SYSTEM_OPTION", "admin", "PUT", `/dropdowns/payment-mode/options/${cash.id}/status`, { isActive: false });
  await refused(409, "BUILT_IN_OPTION", "admin", "DELETE", `/dropdowns/payment-mode/options/${cash.id}`);
  const renamed = optionOf(await ok("admin", "PATCH", `/dropdowns/payment-mode/options/${cash.id}`, { label: "Cash Payment" }), "CASH");
  assert.deepEqual([renamed.id, renamed.code, renamed.label], [cash.id, "CASH", "Cash Payment"]);
  // A built-in option nothing depends on can be switched off and on, and still never deleted.
  const contacted = optionOf(await dropdown("lead-status"), "CONTACTED");
  assert.equal(optionOf(await ok("admin", "PUT", `/dropdowns/lead-status/options/${contacted.id}/status`, { isActive: false }), "CONTACTED").isActive, false);
  await refused(409, "BUILT_IN_OPTION", "admin", "DELETE", `/dropdowns/lead-status/options/${contacted.id}`);
  await ok("admin", "PUT", `/dropdowns/lead-status/options/${contacted.id}/status`, { isActive: true });
});

test("the order is saved only for the complete list", async () => {
  const ids = (await dropdown("lead-purpose")).options.map(({ id }: any) => id);
  const reversed = [...ids].reverse();
  const list = await ok("admin", "PUT", "/dropdowns/lead-purpose/order", { optionIds: reversed });
  assert.deepEqual(list.options.map(({ id }: any) => id), reversed);
  await refused(409, "LIST_CHANGED", "admin", "PUT", "/dropdowns/lead-purpose/order", { optionIds: ids.slice(1) });
  await refused(409, "LIST_CHANGED", "admin", "PUT", "/dropdowns/lead-purpose/order", { optionIds: [...ids.slice(1), randomUUID()] });
  await refused(400, "VALIDATION_ERROR", "admin", "PUT", "/dropdowns/lead-purpose/order", { optionIds: [...ids, ids[0]] });
  await ok("admin", "PUT", "/dropdowns/lead-purpose/order", { optionIds: reversed });
  const history = await audits("lead-purpose");
  assert.equal(history.length, 1, "Saving the same order again is not a change");
  assert.deepEqual([history[0].metadata.oldValue[0], history[0].metadata.newValue[0]], ["Course Enquiry", "Other"]);
});

test("a used option cannot be deleted, only switched off, and the record keeps it", async (t) => {
  // The shared clean-up removes the options before the records that use them.
  t.after(() => inOrg(orgA, async (tx) => {
    const where = { organizationId: orgA };
    await tx.collegeApplicationHistory.deleteMany({ where });
    await tx.collegeApplication.updateMany({ where, data: { examModeId: null } });
    await tx.lead.updateMany({ where, data: { statusOptionId: null, purposeOptionId: null } });
  }));
  const add = async (key: string, label: string, worksLike?: string) => optionOf(await ok("admin", "POST", `/dropdowns/${key}/options`, { label, ...(worksLike ? { worksLike } : {}) }), label);
  const [status, purpose, source, mode, visa] = [
    await add("lead-status", "Visited Office", "CONTACTED"), await add("lead-purpose", "Hostel", "OTHER"), await add("lead-source", "Newspaper", "OTHER"),
    await add("exam-mode", "Phone Exam"), await add("visa-status", "Embassy Query", "ON_HOLD"),
  ];
  const { leadId } = await inOrg(orgA, async (tx) => {
    const student = await tx.student.findFirstOrThrow({ where: { id: students.mine }, select: { leadId: true } });
    await tx.lead.update({ where: { id: student.leadId }, data: { statusOptionId: status.id, purposeOptionId: purpose.id, sourceId: source.id } });
    const { id } = await tx.collegeApplication.findFirstOrThrow({ where: { studentId: students.mine, preference: 1 }, select: { id: true } });
    await tx.collegeApplication.update({ where: { id }, data: { examModeId: mode.id } });
    await tx.collegeApplicationHistory.create({ data: { id: randomUUID(), organizationId: orgA, applicationId: id, changedById: users.admin.id, eventType: "VISA", previousValue: visa.code, newValue: "RECEIVED" } });
    return student;
  });
  for (const [key, { id }] of [["lead-status", status], ["lead-purpose", purpose], ["lead-source", source], ["exam-mode", mode], ["visa-status", visa]] as const) {
    await refused(409, "OPTION_IN_USE", "admin", "DELETE", `/dropdowns/${key}/options/${id}`);
    assert.equal((await ok("admin", "PUT", `/dropdowns/${key}/options/${id}/status`, { isActive: false })).options.find((item: any) => item.id === id).isActive, false);
  }
  const lead = await inOrg(orgA, (tx) => tx.lead.findFirstOrThrow({ where: { id: leadId }, select: { statusOptionId: true, purposeOptionId: true, sourceId: true } }));
  assert.deepEqual(lead, { statusOptionId: status.id, purposeOptionId: purpose.id, sourceId: source.id });
  assert.deepEqual((await audits(status.id)).map(({ action }: any) => action), ["dropdown.option_added", "dropdown.option_deactivated"], "A refused deletion leaves no entry");
});

test("an option nothing uses is deleted, and every change is in the history", async () => {
  const { id, code } = optionOf(await ok("admin", "POST", "/dropdowns/lead-source/options", { label: "Radio", worksLike: "ADS" }), "Radio");
  await ok("admin", "PATCH", `/dropdowns/lead-source/options/${id}`, { label: "FM Radio" });
  await ok("admin", "PATCH", `/dropdowns/lead-source/options/${id}`, { label: "FM Radio" });
  await ok("admin", "PUT", `/dropdowns/lead-source/options/${id}/status`, { isActive: false });
  await ok("admin", "PUT", `/dropdowns/lead-source/options/${id}/status`, { isActive: true });
  const list = await ok("admin", "DELETE", `/dropdowns/lead-source/options/${id}`);
  assert.equal(list.options.some((option: any) => option.id === id), false);
  await refused(404, "NOT_FOUND", "admin", "DELETE", `/dropdowns/lead-source/options/${id}`);
  const history = await audits(id), entry = { dropdown: "lead-source", code };
  assert.ok(history.every(({ actorUserId, recordType }: any) => actorUserId === users.admin.id && recordType === "LeadSource"));
  assert.deepEqual(history.map(({ action, metadata }: any) => [action, metadata]), [
    ["dropdown.option_added", { ...entry, oldValue: null, newValue: { label: "Radio", worksLike: "ADS" } }],
    ["dropdown.option_renamed", { ...entry, oldValue: { label: "Radio" }, newValue: { label: "FM Radio" } }],
    ["dropdown.option_deactivated", { ...entry, oldValue: { isActive: true }, newValue: { isActive: false } }],
    ["dropdown.option_activated", { ...entry, oldValue: { isActive: false }, newValue: { isActive: true } }],
    ["dropdown.option_deleted", { ...entry, oldValue: { label: "FM Radio", worksLike: "ADS" }, newValue: null }],
  ]);
});

test("the older lookups API shows the same list as before and cannot break a system option", async () => {
  const lookups = await ok("admin", "GET", "/lookups?includeInactive=true");
  assert.equal(lookups.some(({ category }: any) => ["lead.status", "lead.purpose", "payment.mode", "lead.response"].includes(category)), false);
  assert.ok(lookups.some(({ category }: any) => category === "college_application.status"));
  const received = lookups.find(({ category, code }: any) => category === "college_application.visa_status" && code === "RECEIVED");
  const onHold = lookups.find(({ category, code }: any) => category === "college_application.visa_status" && code === "ON_HOLD");
  await refused(409, "CODE_LOCKED", "admin", "PATCH", `/lookups/${received.id}`, { code: "GOT_IT" });
  await refused(409, "SYSTEM_OPTION", "admin", "PATCH", `/lookups/${received.id}/deactivate`, {});
  // The edit form always sends the code, so the same code is accepted.
  assert.equal((await ok("admin", "PATCH", `/lookups/${received.id}`, { code: "RECEIVED", label: "Visa Received", sortOrder: 9 })).label, "Visa Received");
  assert.equal((await ok("admin", "PATCH", `/lookups/${onHold.id}/deactivate`, {})).isActive, false);
  // Lead and payment options are out of its reach, and other categories work as before.
  const cash = optionOf(await dropdown("payment-mode"), "CASH");
  await refused(404, "NOT_FOUND", "admin", "PATCH", `/lookups/${cash.id}`, { label: "Changed" });
  await refused(404, "NOT_FOUND", "admin", "PATCH", `/lookups/${cash.id}/deactivate`, {});
  const { id } = await ok("admin", "POST", "/lookups", { category: "test_category", code: "ONE", label: "One" });
  assert.equal((await ok("admin", "PATCH", `/lookups/${id}`, { code: "TWO" })).code, "TWO");
  assert.equal((await ok("admin", "PATCH", `/lookups/${id}/deactivate`, {})).isActive, false);
  // SAAS workspaces keep their rules.
  const saas = { "x-test-workspace": "SAAS" };
  assert.equal((await ok("admin", "PATCH", `/lookups/${received.id}/deactivate`, {}, saas)).isActive, false);
});

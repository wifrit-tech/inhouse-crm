import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { CONFIGURATION_PERMISSIONS } from "@crm/shared";
import { allow, fee, inOrg, orgA, orgB, paymentBody, samara, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { customFieldRouter }, { admissionRouter }, { consultancyRouter }, { studentRouter }, { seedAdmissionLookups }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../admissions/routes.js"),
  import("../consultancy/routes.js"),
  import("../student/routes.js"),
  import("../admissions/lookup-seed.js"),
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
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/consultancy", consultancyRouter);
app.use("/api/student", studentRouter);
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

const { mine, others } = students, moscow = randomUUID();
const APPS = "/organization/admissions/applications", MONEY = `/organization/consultancy/students/${mine}`;
const open = (id: string, who: Who = "admin") => ok(who, "GET", `${APPS}/${id}`);
const save = (id: string, customFields: object) => ["PATCH", `${APPS}/${id}/custom-fields`, { customFields }] as const;
const valuesOf = (where: object) => inOrg<any[]>(orgA, (tx) => tx.customFieldValue.findMany({ where: { organizationId: orgA, ...where } }));
const applicationsOf = (studentId: string) =>
  inOrg<any[]>(orgA, (tx) => tx.collegeApplication.findMany({ where: { organizationId: orgA, studentId, withdrawnAt: null }, orderBy: { preference: "asc" } }));
const logs = (where: object) => inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, ...where }, orderBy: { createdAt: "asc" } }));

test("custom fields: applications, the college choice and payments", async (t) => {
  useFakeCloudinary(t);
  t.after(async () => {
    for (const organizationId of [orgA, orgB]) await clearFields(organizationId);
    await inOrg(orgA, async (tx) => {
      const where = { organizationId: orgA };
      await tx.consultancyEntry.deleteMany({ where: { ...where, type: "REVERSAL" } });
      for (const model of ["consultancyEntry", "collegeApplicationHistory", "collegeApplicationAssignmentHistory", "studentUpdate", "collegeApplication", "employeeCollegeAccess", "notification"]) await tx[model].deleteMany({ where });
    });
  });
  for (const organizationId of [orgA, orgB]) await signIn(organizationId, ["applications:read", "applications:manage", "students:write"]);
  await allow("officer", ["applications:read", "applications:manage"]);
  await inOrg(orgA, async (tx) => {
    await tx.college.create({ data: { id: moscow, organizationId: orgA, name: "Moscow University", city: "Moscow", country: "Russia" } });
    await tx.employeeCollegeAccess.create({ data: { organizationId: orgA, employeeId: users.officer.id, collegeId: samara } });
    await tx.student.update({ where: { id: mine }, data: { userId: users.student.id } });
  });
  const [first, second] = (await applicationsOf(mine)).map(({ id }) => id) as [string, string];

  await t.test("without any field an application and the payment screens are exactly as before", async () => {
    const application = await open(first);
    assert.deepEqual(["customFields" in application, "canEditCustomFields" in application, "customFields" in (await ok("admin", "GET", `${MONEY}/payment-form`))], [false, false, false]);
    assert.deepEqual((await ok("admin", ...save(first, {}))).customFields, []);
  });

  await t.test("who can open an application sees its fields, and nobody else saves them", async () => {
    const remark = await add("application", "Courier No."), customFields = { [remark.id]: "DTDC-1" };
    assert.equal((await open(first)).canEditCustomFields, true);
    await ok("admin", ...save(first, customFields));
    const seen = await open(first, "officer"), [answer] = seen.customFields;
    assert.deepEqual([answer.label, answer.value, seen.canEditCustomFields], ["Courier No.", "DTDC-1", true]);
    // Admission staff save for an application of their own college.
    await ok("officer", ...save(first, { [remark.id]: "DTDC-9" }));
    assert.equal((await open(first)).customFields[0].value, "DTDC-9");
    assert.equal((await open(second)).customFields[0].value, null);
    // Another college stays closed for them: nothing is shown, and nothing is saved.
    await refused(403, "officer", "GET", `${APPS}/${second}`);
    await refused(403, "officer", ...save(second, customFields));
    assert.equal((await valuesOf({ applicationId: second })).length, 0);
    // So does an application of their own college once it is assigned to somebody else, and the settings.
    const assign = (assignedToId: string | null) => inOrg(orgA, (tx) => tx.collegeApplication.update({ where: { id: first }, data: { assignedToId } }));
    await assign(users.admin.id);
    await refused(403, "officer", ...save(first, customFields));
    await assign(null);
    assert.equal((await open(first)).customFields[0].value, "DTDC-9");
    await refused(403, "officer", "GET", FIELDS);
    await refused(403, "officer", "PUT", `${APPS}/${first}/custom-fields`, { customFields });
    // Staff who cannot open applications cannot save either.
    await allow("counsellor", ["students:write"]);
    for (const who of ["counsellor", "accounts", "student"] as const) await refused(403, who, ...save(first, customFields));
    await refused(404, "foreignAdmin", ...save(first, customFields));
    await refused(403, "admin", ...save(first, customFields), SAAS);
    await refused(400, "admin", "PATCH", `${APPS}/${first}/custom-fields`, { customFields, status: "APPLIED" });
    await refused(409, "admin", ...save(first, { unknown: "A" }));
    const [log, byOfficer] = await logs({ action: "custom_field.values_saved", recordId: first });
    assert.equal(byOfficer.actorUserId, users.officer.id);
    assert.deepEqual([log.recordType, log.metadata], ["CollegeApplication", { fields: [{ id: remark.id, label: "Courier No.", change: "filled" }] }]);
    // The history that the student's updates come from stays untouched.
    assert.equal(await inOrg(orgA, (tx) => tx.collegeApplicationHistory.count({ where: { applicationId: first } })), 0);
  });

  await t.test("a required field stops only Additional Details, not the status or the exam", async () => {
    const agent = await add("application", "Visa Agent", "CHECKBOX", { isRequired: true });
    const view = await formOf("application"), field = view.fields.find(({ id }) => id === agent.id)!;
    assert.deepEqual([field.emptyCount, view.recordCount], [view.recordCount, 3]);
    await refused(400, "admin", ...save(second, {}));
    await ok("admin", "PATCH", `${APPS}/${second}/status`, { status: "READY_FOR_SUBMISSION" });
    await ok("admin", "PATCH", `${APPS}/${second}/status`, { status: "APPLIED" });
    await ok("admin", "PATCH", `${APPS}/${second}/exam`, { examStatus: "SCHEDULED" });
    // No is an answer.
    await ok("admin", ...save(second, { [agent.id]: "NO" }));
    assert.equal((await formOf("application")).fields.find(({ id }) => id === agent.id)!.emptyCount, 2);
    await change("application", agent, { isRequired: false });
  });

  await t.test("a student cannot leave a college while its application has a filled field, also a hidden one. An emptied field locks nothing", async () => {
    const field = (await formOf("application")).fields.find(({ label }) => label === "Courier No.")!, other = await add("application", "Folder No.");
    const choose = (...collegeIds: string[]) => ["student", "PUT", "/student/me/preferences", { collegeIds }] as const;
    /** An application nobody has worked on, as right after the student chose the college. */
    const restart = async () => {
      await inOrg(orgA, async (tx) => {
        const where = { organizationId: orgA, application: { studentId: mine } };
        await tx.customFieldValue.deleteMany({ where });
        await tx.collegeApplicationHistory.deleteMany({ where });
        await tx.collegeApplicationAssignmentHistory.deleteMany({ where });
        await tx.studentUpdate.deleteMany({ where: { organizationId: orgA } });
        await tx.collegeApplication.updateMany({ where: { studentId: mine }, data: { statusId: null, examStatusId: null, assignedToId: null } });
      });
      return (await applicationsOf(mine)).map(({ id }) => id) as [string, string];
    };
    const colleges = async () => (await applicationsOf(mine)).map(({ collegeId }) => collegeId);

    // Nothing filled in: the student can change, as before.
    await restart();
    const [kept, other2] = await colleges() as [string, string];
    await ok(...choose(kept, moscow));
    assert.deepEqual(await colleges(), [kept, moscow]);

    // Filled in: locked, and the value is safe.
    const [, id] = await restart();
    await ok("admin", ...save(id, { [field.id]: "DTDC-2", [other.id]: "F-1" }));
    for (const choice of [[kept], [kept, other2], [moscow, kept]]) assert.match(await refused(409, ...choose(...choice)), /already being processed/);
    assert.deepEqual([await colleges(), (await valuesOf({ applicationId: id })).length], [[kept, moscow], 2]);
    // The choice that keeps this college in its place is still open.
    await ok(...choose(other2, moscow));
    assert.deepEqual([await colleges(), (await valuesOf({ applicationId: id })).length], [[other2, moscow], 2]);

    // One of two emptied: one filled value is left, so still locked.
    await ok("admin", ...save(id, { [other.id]: "" }));
    await refused(409, ...choose(other2));

    // The field is deleted from the form while the value is there: still locked.
    await remove("application", field);
    assert.equal((await open(id)).customFields.some((item: Field) => item.id === field.id), false);
    await refused(409, ...choose(other2));
    await ok("admin", "POST", `${FIELDS}/application/fields/${field.id}/restore`);

    // Emptied completely: no lock, the college can be changed again.
    await ok("admin", ...save(id, { [field.id]: "" }));
    assert.equal((await valuesOf({ applicationId: id })).length, 0);
    await ok(...choose(other2));
    assert.deepEqual(await colleges(), [other2]);
  });

  await t.test("replacing a college keeps the values on the old application, and the new one starts empty", async () => {
    const [{ id }] = await applicationsOf(others) as [{ id: string }], field = (await formOf("application")).fields.find(({ label }) => label === "Courier No.")!;
    await ok("admin", ...save(id, { [field.id]: "DTDC-3" }));
    await ok("admin", "POST", `${APPS}/${id}/withdraw-and-replace`, { collegeId: moscow });
    const [replacement] = await applicationsOf(others);
    assert.notEqual(replacement.id, id);
    assert.deepEqual([(await valuesOf({ applicationId: id }))[0].value, (await valuesOf({ applicationId: replacement.id })).length], ["DTDC-3", 0]);
  });

  await t.test("payments: the fields are saved with the payment, and reversing or viewing it never depends on them", async () => {
    const ledgerId = (await ok("admin", "POST", "/organization/consultancy/ledgers", { name: "Main" })).id;
    await ok("admin", "PUT", `${MONEY}/fee`, fee("90000", null));
    const pay = async (customFields?: unknown, fields: Record<string, string> = {}) => call("admin", "POST", `${MONEY}/payments`, paymentBody({
      ledgerId, currentDues: String((await ok("admin", "GET", `${MONEY}/payment-form`)).fee.dues), ...(customFields === undefined ? {} : { customFields: typeof customFields === "string" ? customFields : JSON.stringify(customFields) }), ...fields,
    }));
    const paid = async (...args: Parameters<typeof pay>) => {
      const { status, text, json } = await pay(...args);
      assert.equal(status, 201, text);
      return json.data.entryId as string;
    };
    const line = async (id: string) => (await ok("admin", "GET", `${MONEY}/statement`)).lines.find((item: any) => item.id === id);
    const reverse = (id: string) => call("admin", "POST", `${MONEY}/entries/${id}/reversal`, { reason: "Wrong entry.", requestId: randomUUID() });
    const before = await paid();
    assert.equal("customFields" in (await line(before)), false);

    const slip = await add("consultancy-payment", "Slip Book No.", "TEXT", { isRequired: true }), day = await add("consultancy-payment", "Deposit Date", "DATE");
    assert.equal((await formOf("consultancy-payment")).recordCount, null);
    assert.deepEqual((await ok("admin", "GET", `${MONEY}/payment-form`)).customFields.map(({ label, isRequired }: Field) => [label, isRequired]), [["Slip Book No.", true], ["Deposit Date", false]]);
    const entries = () => inOrg(orgA, (tx) => tx.consultancyEntry.count({ where: { organizationId: orgA } })), count = await entries();
    for (const wrong of [undefined, {}, { [slip.id]: " " }, { [slip.id]: "1", [day.id]: "tomorrow" }, "not json", "[]", { [slip.id]: 7 }]) assert.equal((await pay(wrong)).status, 400, JSON.stringify(wrong));
    assert.equal((await pay({ [slip.id]: "1", unknown: "A" })).status, 409);
    assert.match((await pay({ [slip.id]: "4111 1111 1111 1111" }, { mode: "CARD" })).json.message, /full card number/);
    assert.equal(await entries(), count, "a refused payment saves nothing");

    const id = await paid({ [slip.id]: "SB-77 \u0939\u093f\u0928\u094d\u0926\u0940", [day.id]: "2027-01-01" });
    assert.deepEqual((await line(id)).customFields.map(({ label, value }: Field) => [label, value]), [["Slip Book No.", "SB-77 \u0939\u093f\u0928\u094d\u0926\u0940"], ["Deposit Date", "2027-01-01"]]);
    // The longest text in every field fits into the form.
    await paid({ [slip.id]: "\u0939".repeat(500) });

    // The older payment has no value in the required field and can still be reversed.
    assert.equal((await reverse(before)).status, 201);
    const cheque = await paid({ [slip.id]: "CH" }, { mode: "CHEQUE" });
    await change("consultancy-payment", day, { isRequired: true });
    await ok("admin", "PATCH", `${MONEY}/payments/${cheque}/cheque`, { status: "CLEARED" });
    // After deleting the field from the form, old payments still show it, and the reversal has none.
    await remove("consultancy-payment", slip);
    assert.equal((await ok("admin", "GET", `${MONEY}/payment-form`)).customFields.length, 1);
    assert.equal((await line(id)).customFields.length, 2);
    const { status, json } = await reverse(id);
    assert.equal(status, 201);
    assert.equal((await line(id)).customFields.length, 2);
    assert.equal("customFields" in (await line(json.data?.id ?? json.data?.entryId ?? "") ?? {}), false);
    const log = await logs({ action: "custom_field.values_saved", recordId: id });
    assert.deepEqual([log.length, log[0].recordType, JSON.stringify(log).includes("SB-77")], [1, "ConsultancyEntry", false]);
  });
});

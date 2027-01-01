import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { CONFIGURATION_PERMISSIONS } from "@crm/shared";
import { allow, fee, inOrg, orgA, paymentBody, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { customFieldRouter }, { crmLeadRouter }, { admissionRouter }, { consultancyRouter }, { studentRouter }, { notificationRouter }, { seedAdmissionLookups }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../leads/crm-routes.js"),
  import("../admissions/routes.js"),
  import("../consultancy/routes.js"),
  import("../student/routes.js"),
  import("../notifications/routes.js"),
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
app.use("/api/crm/leads", crmLeadRouter);
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/consultancy", consultancyRouter);
app.use("/api/student", studentRouter);
app.use("/api/notifications", notificationRouter);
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

/** Text that appears nowhere else, in the names, the help texts, the options and the values of the fields. */
const MARK = "ZQXMARK";

test("a student never receives a custom field or its value", async (t) => {
  useFakeCloudinary(t);
  t.after(async () => {
    await clearFields(orgA);
    await inOrg(orgA, async (tx) => {
      const where = { organizationId: orgA };
      for (const model of ["consultancyEntry", "collegeApplicationHistory", "studentUpdate", "collegeApplication", "leadActivity", "notification"]) await tx[model].deleteMany({ where });
    });
  });
  await signIn(orgA, ["applications:read", "applications:manage", "leads:read", "leads:update"]);
  const { mine } = students, MONEY = `/organization/consultancy/students/${mine}`, LEADS = "/crm/leads";
  await inOrg(orgA, (tx) => tx.student.update({ where: { id: mine }, data: { userId: users.student.id } }));
  const { leadId } = await inOrg<any>(orgA, (tx) => tx.student.findUniqueOrThrow({ where: { id: mine } }));
  // A lead can only be saved with a phone number or an email.
  await inOrg(orgA, (tx) => tx.lead.update({ where: { id: leadId }, data: { email: "asha@test.invalid" } }));
  const applications = await inOrg<any[]>(orgA, (tx) => tx.collegeApplication.findMany({ where: { studentId: mine } }));
  const ledgerId = (await ok("admin", "POST", "/organization/consultancy/ledgers", { name: "Main" })).id;
  await ok("admin", "PUT", `${MONEY}/fee`, fee("90000", null));

  // Every form gets a text and a dropdown, filled in.
  const answers: Record<string, Record<string, string>> = {};
  for (const form of ["lead", "application", "consultancy-payment"]) {
    const note = await add(form, `${MARK} note`, "TEXT", { hint: `${MARK} hint` }), list = await add(form, `${MARK} list`, "DROPDOWN", { options: [{ label: `${MARK} option` }] });
    answers[form] = { [note.id]: `${MARK} value ${randomInt(1_000_000)}`, [list.id]: list.options[0]!.id };
  }
  await ok("admin", "PATCH", `${LEADS}/${leadId}`, { customFields: answers.lead });
  for (const { id } of applications) await ok("admin", "PATCH", `/organization/admissions/applications/${id}/custom-fields`, { customFields: answers.application });
  const { dues } = (await ok("admin", "GET", `${MONEY}/payment-form`)).fee;
  const { entryId } = await ok("admin", "POST", `${MONEY}/payments`, paymentBody({ ledgerId, currentDues: String(dues), customFields: JSON.stringify(answers["consultancy-payment"]) }, [new File([Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("x")])], "slip.png")]));
  // A change that reaches the student's updates and notifications.
  await ok("admin", "PATCH", `/organization/admissions/applications/${applications[0].id}/status`, { status: "DOCUMENTS_PENDING" });

  await t.test("staff do see them", async () => {
    for (const path of [`${LEADS}/${leadId}`, `/organization/admissions/applications/${applications[0].id}`, `${MONEY}/statement`])
      assert.match((await call("admin", "GET", path)).text, new RegExp(`${MARK} value`), path);
  });

  await t.test("nothing the student portal can read contains them", async () => {
    const ids = [...Object.values(answers).flatMap((answer) => Object.keys(answer))];
    const readable = (studentRouter as any).stack.flatMap(({ route }: any) => (route?.methods.get ? [String(route.path)] : [])) as string[];
    // Every readable address of the portal, so a new one is checked too.
    assert.ok(readable.length >= 10);
    const fill: Record<string, string> = { applicationId: applications[0].id, kind: "letter", entryId, index: "0", refundId: "none", attemptId: "none", id: "none" };
    const statuses = new Map<string, number>();
    for (const path of readable) {
      const address = `/student${path.replace(/:(\w+)/g, (_all, name: string) => fill[name] ?? "none")}`, { status, text } = await call("student", "GET", address);
      statuses.set(path, status);
      for (const secret of [MARK, "customField", ...ids]) assert.equal(text.includes(secret), false, `${path} contains ${secret}`);
    }
    for (const path of ["/me", "/me/updates", "/me/payments", "/me/registration-letter"]) assert.equal(statuses.get(path), 200, path);
    const notices = await call("student", "GET", "/notifications");
    assert.equal(notices.text.includes(MARK), false);
    // Changing something answers with the student's own data, which must not contain them either.
    const colleges = applications.sort((a, b) => a.preference - b.preference).map(({ collegeId }) => collegeId);
    const saved = await call("student", "PUT", "/student/me/preferences", { collegeIds: colleges });
    assert.deepEqual([saved.status, saved.text.includes(MARK)], [200, false]);
  });

  await t.test("the student is refused on every staff address of the fields, also with all permissions", async () => {
    await allow("student", [...CONFIGURATION_PERMISSIONS, "leads:read", "leads:update", "applications:read", "applications:manage", "consultancy:receivables", "consultancy:statement", "consultancy:collect"]);
    for (const [method, path, body] of [
      ["GET", FIELDS], ["POST", `${FIELDS}/lead/fields`, { label: "Mine", type: "TEXT" }], ["GET", `${LEADS}/form-options`], ["GET", `${LEADS}/${leadId}`],
      ["PATCH", `${LEADS}/${leadId}`, { customFields: answers.lead }], ["GET", `/organization/admissions/applications/${applications[0].id}`],
      ["PATCH", `/organization/admissions/applications/${applications[0].id}/custom-fields`, { customFields: answers.application }], ["GET", `${MONEY}/payment-form`], ["GET", `${MONEY}/statement`],
    ] as const) {
      const { status, text } = await call("student", method, path, body);
      assert.deepEqual([status, text.includes(MARK)], [403, false], `${method} ${path}`);
    }
  });
});

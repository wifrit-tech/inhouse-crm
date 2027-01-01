import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import pg from "pg";
import { arrangeColumns, CONFIGURATION_PERMISSIONS, LAYOUT_PAGE_KEYS, mergeOrder, PAGE_LAYOUTS, type LayoutPageKey, type ListLayout } from "@crm/shared";
import { allow, fee, inOrg, orgA, orgB, samara, students, users, type Who } from "../consultancy/consultancy-test-setup.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { customFieldRouter }, { layoutRouter }, { crmLeadRouter }, { admissionRouter }, { studentStaffRouter }, { paymentsRouter }, { consultancyRouter }, { seedAdmissionLookups }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("../custom-fields/routes.js"),
  import("./routes.js"),
  import("../leads/crm-routes.js"),
  import("../admissions/routes.js"),
  import("../student/staff-routes.js"),
  import("../payments/routes.js"),
  import("../consultancy/routes.js"),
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
app.use("/api/organization/layouts", layoutRouter);
app.use("/api/crm/leads", crmLeadRouter);
app.use("/api/organization/admissions", admissionRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/payments", paymentsRouter);
app.use("/api/organization/consultancy", consultancyRouter);
app.use(errorHandler);
// Never keeps the process open, so a failed clean-up shows its error instead of waiting.
const server = app.listen(0).unref();
const address = server.address();
assert.ok(address && typeof address !== "string");
after(() => new Promise((resolve) => server.close(resolve)));

/** Sees every statement the API sends to the database, and can make those about layouts fail. */
const database = { statements: [] as string[], layoutsFail: false };
const sendQuery = pg.Client.prototype.query as (...args: unknown[]) => unknown;
(pg.Client.prototype as { query: unknown }).query = function (this: unknown, ...args: unknown[]) {
  const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string })?.text ?? "";
  database.statements.push(text);
  if (database.layoutsFail && text.includes("PageLayout")) return Promise.reject(new Error("The layouts cannot be read."));
  return sendQuery.apply(this, args);
};
after(() => { (pg.Client.prototype as { query: unknown }).query = sendQuery; });
const about = (table: string) => database.statements.filter((text) => text.includes(`"${table}"`)).length;

const SAAS = { "x-test-workspace": "SAAS" }, LAYOUTS = "/organization/layouts", FIELDS = "/organization/custom-fields", MONEY = "/organization/consultancy";
const LISTS: Record<LayoutPageKey, string> = {
  leads: "/crm/leads",
  applications: "/organization/admissions/applications",
  "exam-interview": "/organization/admissions/applications?view=exam-interview",
  students: "/organization/students",
  payments: "/organization/payments",
  "student-consultancy": `${MONEY}/students`,
  "fees-receivable": `${MONEY}/receivables`,
  "student-receipts": `${MONEY}/receipts`,
  refunds: `${MONEY}/refunds`,
  "cancelled-students": `${MONEY}/cancelled`,
};
const EXPORTS = { "student-consultancy": `${MONEY}/export/students`, "fees-receivable": `${MONEY}/export/receivables`, "cancelled-students": `${MONEY}/export/cancelled` } as const;
const tokens = new Map<Who, string>();
const call = async (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  try { return { status: response.status, json: JSON.parse(text) as any, text }; } catch { return { status: response.status, json: null as any, text }; }
};
const read = async (who: Who, path: string, headers?: Record<string, string>) => {
  const { status, json, text } = await call(who, "GET", path, undefined, headers);
  assert.equal(status, 200, `${path} ${text}`);
  return json;
};
const layoutIn = (json: any): ListLayout | undefined => (Array.isArray(json.data) ? json.meta.layout : json.data.layout);
const layoutOf = async (page: LayoutPageKey, who: Who = "admin") => layoutIn(await read(who, LISTS[page]));
const change = async (method: string, path: string, body: unknown) => {
  const { status, json, text } = await call("admin", method, path, body);
  assert.ok(status < 300, `${method} ${path} ${text}`);
  return json.data;
};
const pageOf = async (page: LayoutPageKey) => (await read("admin", LAYOUTS)).data.find(({ key }: any) => key === page);
/** Saves a draft with some columns hidden, some turned on, and some moved to the front. */
const draft = async (page: LayoutPageKey, { hide = [], show = [], first = [] }: { hide?: string[]; show?: string[]; first?: string[] }) => {
  const { columns, version } = await pageOf(page);
  const all = columns.map(({ key, shown }: any) => ({ key, shown: show.includes(key) || (shown && !hide.includes(key)) }));
  return change("PUT", `${LAYOUTS}/${page}/draft`, { version, columns: [...first.map((key) => all.find((column: any) => column.key === key)), ...all.filter(({ key }: any) => !first.includes(key))] });
};
const act = async (page: LayoutPageKey, action: "publish" | "reset") => change("POST", `${LAYOUTS}/${page}/${action}`, { version: (await pageOf(page)).version });
const publish = async (page: LayoutPageKey, changes: Parameters<typeof draft>[1]) => { await draft(page, changes); await act(page, "publish"); };
const everyList = async () => Object.fromEntries(await Promise.all(LAYOUT_PAGE_KEYS.map(async (page) => [page, (await read("admin", LISTS[page]))]))) as Record<LayoutPageKey, any>;
/** The header line of a CSV export. */
const fileHeader = async (page: keyof typeof EXPORTS, columns?: string) => {
  const { status, text } = await call("admin", "GET", `${EXPORTS[page]}?format=csv${columns ? `&columns=${columns}` : ""}`);
  assert.equal(status, 200, text);
  return text.replace("\uFEFF", "").split("\r\n")[0]!.replaceAll('"', "").split(",");
};

const columns = (...keys: string[]) => keys.map((key) => ({ key }));
const keysOf = (list: Array<{ key: string }>) => list.map(({ key }) => key);
const onPage = (layout: unknown, list = columns("#", ...keysOf([...PAGE_LAYOUTS["cancelled-students"].columns]))) =>
  keysOf(arrangeColumns("cancelled-students", list, layout, ({ id }) => ({ key: `field:${id}` })));

test("how a page arranges its columns", async (t) => {
  const original = onPage(undefined);

  await t.test("a missing or damaged layout leaves the page as it is", () => {
    for (const broken of [undefined, null, 5, "x", [], {}, { order: [] }, { order: "paid", hidden: [], fields: [] }, { order: [1], hidden: [], fields: [] }, { order: [], hidden: null, fields: [] },
      { order: [], hidden: ["paid"] }, { order: [], hidden: ["paid"], fields: [null] }, { order: [], hidden: ["paid"], fields: [{ id: "a", label: "A", type: "DROPDOWN" }] }, { order: [], hidden: ["paid"], fields: [{ id: "a", label: "A", type: "DROPDOWN", options: [null] }] }])
      assert.deepEqual(onPage(broken), original, JSON.stringify(broken));
  });
  await t.test("# stays first, and the name and the buttons cannot be hidden", () => {
    const layout = { order: ["paid", "#", "dues"], hidden: ["#", "fullName", "actions", "phone"], fields: [] };
    const result = onPage(layout);
    assert.equal(result[0], "#");
    for (const key of ["fullName", "actions"]) assert.ok(result.includes(key), key);
    assert.equal(result.includes("phone"), false);
    assert.equal(new Set(result).size, result.length);
  });
  await t.test("a layout never adds a column this user does not get", () => {
    const order = ["actions", "paid", "fullName", "secret"];
    assert.deepEqual(onPage({ order, hidden: [], fields: [] }, columns("#", "fullName", "paid")), ["#", "paid", "fullName"]);
  });
  await t.test("a column that is newer than the layout is shown in its original place", () => {
    assert.deepEqual(onPage({ order: ["paid", "fullName"], hidden: ["dues"], fields: [] }, columns("#", "fullName", "new", "paid", "dues")), ["#", "paid", "fullName", "new"]);
    assert.deepEqual(mergeOrder(["a", "b", "c", "d"], ["d", "b"]), ["a", "d", "b", "c"]);
  });
});

test("the ten list pages with layouts", async (t) => {
  t.after(async () => {
    database.layoutsFail = false;
    for (const organizationId of [orgA, orgB])
      await inOrg(organizationId, async (tx) => {
        const where = { organizationId };
        for (const model of ["pageLayout", "customFieldValue", "customField", "collegeApplicationHistory", "collegeApplicationAssignmentHistory", "collegeApplication", "employeeCollegeAccess"]) await tx[model].deleteMany({ where });
      });
  });
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await seedAdmissionLookups(tx, organizationId);
      await tx.roleGrant.createMany({
        data: [...CONFIGURATION_PERMISSIONS, "leads:read", "leads:export", "applications:read", "applications:manage", "students:read", "payments:read", "payments:verify"]
          .map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })),
        skipDuplicates: true,
      });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const { familyId } = await tx.refreshToken.findFirstOrThrow({ where: { userId: member.id }, select: { familyId: true } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
    });
  await allow("officer", ["applications:read", "applications:manage"]);
  await inOrg(orgA, async (tx) => {
    await tx.roleGrant.create({ data: { id: randomUUID(), organizationId: orgA, role: "COUNSELLOR", permission: "leads:read", scope: "SELF" } });
    await tx.employeeCollegeAccess.create({ data: { organizationId: orgA, employeeId: users.officer.id, collegeId: samara } });
  });
  const money = await call("admin", "PUT", `${MONEY}/students/${students.mine}/fee`, fee("90000", null));
  assert.equal(money.status, 200, money.text);
  const untouched = await everyList(), untouchedFiles: Record<string, string> = {};
  for (const page of Object.keys(EXPORTS) as Array<keyof typeof EXPORTS>) untouchedFiles[page] = (await call("admin", "GET", `${EXPORTS[page]}?format=csv`)).text;

  await t.test("without a published layout every answer is as before, also with a draft", async () => {
    for (const page of LAYOUT_PAGE_KEYS) assert.equal(layoutIn(untouched[page]), undefined, page);
    assert.ok(untouched.leads.data.length === 3 && untouched.applications.data.length === 3);
    for (const page of LAYOUT_PAGE_KEYS) await draft(page, { hide: [PAGE_LAYOUTS[page].columns.find((column) => !("fixed" in column))!.key] });
    assert.deepEqual(await everyList(), untouched);
    for (const [page, path] of Object.entries(EXPORTS)) assert.equal((await call("admin", "GET", `${path}?format=csv`)).text, untouchedFiles[page], page);
  });

  await t.test("publishing reaches only its own page, and a reset brings the old answer back", async () => {
    for (const page of LAYOUT_PAGE_KEYS) {
      await act(page, "publish");
      const now = await everyList(), hidden = PAGE_LAYOUTS[page].columns.find((column) => !("fixed" in column))!.key;
      assert.deepEqual([layoutIn(now[page])?.hidden, layoutIn(now[page])?.order.includes(hidden)], [[hidden], false], page);
      for (const other of LAYOUT_PAGE_KEYS.filter((item) => item !== page)) assert.deepEqual(now[other], untouched[other], `${page} changed ${other}`);
      // Hiding is not a permission: the rows are complete.
      const list = (json: any) => (Array.isArray(json.data) ? json.data : json.data.payments);
      assert.deepEqual(list(now[page]), list(untouched[page]), page);
      await act(page, "reset");
    }
    assert.deepEqual(await everyList(), untouched);
  });

  await t.test("another organization and a SAAS workspace never get the layout", async () => {
    for (const page of LAYOUT_PAGE_KEYS) await publish(page, { hide: [PAGE_LAYOUTS[page].columns.find((column) => !("fixed" in column))!.key] });
    for (const page of LAYOUT_PAGE_KEYS) assert.equal(await layoutOf(page, "foreignAdmin"), undefined, page);
    database.statements.length = 0;
    const saas = await read("admin", LISTS.leads, SAAS);
    assert.deepEqual(saas.meta, untouched.leads.meta);
    assert.deepEqual([about("PageLayout"), about("CustomField")], [0, 0]);
    // The word is unknown there, as before.
    assert.equal((await call("admin", "GET", `${LISTS.leads}?layout=draft`, undefined, SAAS)).status, 400);
    for (const page of LAYOUT_PAGE_KEYS) await act(page, "reset");
  });

  await t.test("the three exports leave out hidden columns, whatever the page asks for", async () => {
    const all = { "student-consultancy": await fileHeader("student-consultancy"), "fees-receivable": await fileHeader("fees-receivable"), "cancelled-students": await fileHeader("cancelled-students") };
    await publish("student-consultancy", { hide: ["phone", "totalFee"], first: ["college"] });
    await publish("fees-receivable", { hide: ["paid"] });
    await publish("cancelled-students", { hide: ["cancelReason"] });
    // The order in the file stays.
    assert.deepEqual(await fileHeader("student-consultancy"), all["student-consultancy"].filter((name) => !["Mobile No", "Total Fee"].includes(name)));
    // The page shows the concession inside Paid, so both leave the file.
    assert.deepEqual(await fileHeader("fees-receivable"), all["fees-receivable"].filter((name) => !["Paid", "Concession"].includes(name)));
    assert.deepEqual(await fileHeader("cancelled-students"), all["cancelled-students"].filter((name) => name !== "Reason"));
    assert.deepEqual(await fileHeader("student-consultancy", "fullName,phone,totalFee,college"), ["#", "Student Name", "University/College"]);
    const empty = await call("admin", "GET", `${EXPORTS["student-consultancy"]}?format=csv&columns=phone`);
    assert.deepEqual([empty.status, /at least one column/.test(empty.json.message)], [400, true]);
    for (const page of Object.keys(EXPORTS) as Array<keyof typeof EXPORTS>) {
      await act(page, "reset");
      assert.equal((await call("admin", "GET", `${EXPORTS[page]}?format=csv`)).text, untouchedFiles[page]);
      // Every column that can be hidden is known to the file under the same key.
      for (const column of PAGE_LAYOUTS[page].columns.filter((item) => item.key !== "actions"))
        for (const key of "exportKeys" in column ? column.exportKeys : [column.key]) assert.equal((await fileHeader(page, key)).length, 2, `${page} ${key}`);
    }
  });

  const addField = async (form: string, body: object) => (await change("POST", `${FIELDS}/${form}/fields`, body)).fields.at(-1);
  const values = async (rows: Array<{ fieldId: string; value: string; leadId?: string; applicationId?: string }>) =>
    inOrg(orgA, (tx) => tx.customFieldValue.createMany({ data: rows.map((row) => ({ id: randomUUID(), organizationId: orgA, ...row })) }));

  await t.test("custom fields in the lists: only when published, and only for rows the user may see", async () => {
    const batch = await addField("lead", { label: "Batch Time", type: "DROPDOWN", options: [{ label: "Morning" }, { label: "Evening" }] }), hobby = await addField("lead", { label: "Hobby", type: "TEXT" });
    const passport = await addField("application", { label: "Passport Ready", type: "CHECKBOX" });
    const leads = untouched.leads.data as any[], applications = untouched.applications.data as any[];
    const mine = leads.find(({ name }) => name === "mine"), others = leads.find(({ name }) => name === "others"), application = applications.find(({ college }) => college.id === samara);
    await values([
      { fieldId: batch.id, value: batch.options[1].id, leadId: mine.id }, { fieldId: batch.id, value: batch.options[0].id, leadId: others.id },
      { fieldId: hobby.id, value: "Secret hobby", leadId: mine.id }, { fieldId: passport.id, value: "YES", applicationId: application.id },
    ]);
    assert.deepEqual(await everyList(), untouched);

    await publish("leads", { show: [`field:${batch.id}`], first: ["name", `field:${batch.id}`] });
    const answer = await read("admin", LISTS.leads), layout = layoutIn(answer)!;
    assert.deepEqual(layout.order.slice(0, 2), ["name", `field:${batch.id}`]);
    assert.deepEqual(layout.fields, [{ id: batch.id, label: "Batch Time", type: "DROPDOWN", options: batch.options.map(({ id, label, isActive }: any) => ({ id, label, isActive })) }]);
    const valuesOf = (json: any) => Object.fromEntries(json.data.map((lead: any) => [lead.name, lead.customValues]));
    assert.deepEqual(valuesOf(answer), { mine: { [batch.id]: batch.options[1].id }, others: { [batch.id]: batch.options[0].id }, cancelled: {} });
    // A custom field that is not shown is not sent, unlike a hidden column of the CRM.
    assert.equal(JSON.stringify(answer).includes("Secret hobby"), false);
    assert.equal(JSON.stringify(await read("counsellor", LISTS.leads)).includes(others.id), false);
    assert.deepEqual(valuesOf(await read("counsellor", LISTS.leads)), { mine: { [batch.id]: batch.options[1].id }, cancelled: {} });
    // The lead export does not change.
    assert.equal((await call("admin", "GET", "/crm/leads/export")).text.includes("Batch Time"), false);

    // Applications and Exam / Interview share their rows but not their layout.
    await publish("exam-interview", { show: [`field:${passport.id}`] });
    assert.deepEqual(await read("admin", LISTS.applications), untouched.applications);
    for (const who of ["admin", "officer"] as Who[]) {
      const list = await read(who, LISTS["exam-interview"]);
      assert.deepEqual(layoutIn(list)!.order.slice(-2), [`field:${passport.id}`, "actions"]);
      assert.deepEqual(list.data.find(({ id }: any) => id === application.id).customValues, { [passport.id]: "YES" });
    }
    assert.equal((await read("officer", LISTS["exam-interview"])).data.length, 1);

    // Deleted with values: the column goes at once and comes back with a restore.
    await change("DELETE", `${FIELDS}/lead/fields/${batch.id}`, undefined);
    const without = await read("admin", LISTS.leads);
    assert.deepEqual([layoutIn(without)!.fields, layoutIn(without)!.order.includes(`field:${batch.id}`), "customValues" in without.data[0]], [[], false, false]);
    await change("POST", `${FIELDS}/lead/fields/${batch.id}/restore`, undefined);
    assert.deepEqual(await read("admin", LISTS.leads), answer);
  });

  await t.test("the number of queries does not grow with the rows", async () => {
    const count = async (path: string) => { database.statements.length = 0; const { data } = await read("admin", path); return { rows: data.length, layout: about("PageLayout"), fields: about("CustomField"), values: about("CustomFieldValue") }; };
    assert.deepEqual(await count(`${LISTS.leads}?limit=1`), { rows: 1, layout: 1, fields: 1, values: 1 });
    assert.deepEqual(await count(LISTS.leads), { rows: 3, layout: 1, fields: 1, values: 1 });
    // Without a custom column, only the layout is read.
    assert.deepEqual(await count(LISTS.applications), { rows: 3, layout: 1, fields: 0, values: 0 });
  });

  await t.test("the preview is only for people who manage layouts, and changes nothing for others", async () => {
    const [field] = (await pageOf("leads")).columns.filter(({ label }: any) => label === "Hobby"), published = await read("admin", LISTS.leads);
    await draft("leads", { hide: ["phone"], show: [field.key] });
    const preview = `${LISTS.leads}?layout=draft`, seen = await read("admin", preview);
    assert.deepEqual([layoutIn(seen)!.hidden, layoutIn(seen)!.fields.map(({ label }) => label).sort()], [["phone"], ["Batch Time", "Hobby"]]);
    assert.ok(JSON.stringify(seen).includes("Secret hobby"));
    assert.deepEqual(layoutIn(seen), (await pageOf("leads")).draftLayout);
    assert.deepEqual(await read("admin", LISTS.leads), published);
    // Somebody else who opens the same link gets the published columns.
    assert.deepEqual(await read("counsellor", preview), await read("counsellor", LISTS.leads));
    await draft("applications", { hide: ["college"] });
    assert.deepEqual(layoutIn(await read("admin", `${LISTS.applications}?layout=draft`))!.hidden, ["college"]);
    assert.equal(layoutIn(await read("officer", `${LISTS.applications}?layout=draft`)), undefined);
    assert.equal((await call("admin", "GET", `${LISTS.applications}?view=batches`)).status, 400);
    for (const page of ["leads", "applications", "exam-interview"] as const) await act(page, "reset");
  });

  await t.test("a damaged layout, or one that cannot be read, never stops a list or an export", async () => {
    for (const page of LAYOUT_PAGE_KEYS) await publish(page, { hide: [PAGE_LAYOUTS[page].columns.find((column) => !("fixed" in column))!.key] });
    assert.ok(layoutIn((await everyList()).leads));
    database.layoutsFail = true;
    assert.deepEqual(await everyList(), untouched);
    for (const [page, path] of Object.entries(EXPORTS)) assert.equal((await call("admin", "GET", `${path}?format=csv`)).text, untouchedFiles[page], page);
    database.layoutsFail = false;
    for (const broken of [5, {}, [], [{ key: "phone" }], [null]]) {
      await inOrg(orgA, (tx) => tx.pageLayout.updateMany({ where: { organizationId: orgA }, data: { published: broken } }));
      assert.deepEqual(await everyList(), untouched, JSON.stringify(broken));
    }
    for (const [page, path] of Object.entries(EXPORTS)) assert.equal((await call("admin", "GET", `${path}?format=csv`)).text, untouchedFiles[page], page);
  });
});

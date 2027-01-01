import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { CONFIGURATION_PERMISSIONS, LAYOUT_PAGE_KEYS, PAGE_LAYOUTS } from "@crm/shared";
import { allow, inOrg, orgA, orgB, users, type Who } from "../consultancy/consultancy-test-setup.js";

const [{ accessToken }, { errorHandler }, { admissionRoleApiBoundary }, { customFieldRouter }, { layoutRouter }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("../custom-fields/routes.js"),
  import("./routes.js"),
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
app.use(errorHandler);
// Never keeps the process open, so a failed clean-up shows its error instead of waiting.
const server = app.listen(0).unref();
const address = server.address();
assert.ok(address && typeof address !== "string");
after(() => new Promise((resolve) => server.close(resolve)));

const SAAS = { "x-test-workspace": "SAAS" }, LAYOUTS = "/organization/layouts", LEAD_FIELDS = "/organization/custom-fields/lead/fields";
const tokens = new Map<Who, string>();
const call = async (who: Who | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, {
    method,
    headers: { ...(who ? { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, json: (await response.json()) as any };
};
const ok = async (...args: Parameters<typeof call>) => {
  const { status, json } = await call(...args);
  assert.ok(status < 300, `${args[1]} ${args[2]} ${status} ${JSON.stringify(json)}`);
  return json.data;
};
const refused = async (status: number, code: string, ...args: Parameters<typeof call>) => {
  const { status: actual, json } = await call(...args);
  assert.deepEqual([actual, json.error], [status, code], `${args[1]} ${args[2]} ${JSON.stringify(args[3])} ${JSON.stringify(json)}`);
  return json.message as string;
};
const pageOf = async (page: string, who: Who = "admin") => (await ok(who, "GET", LAYOUTS)).find(({ key }: any) => key === page);
const plain = (columns: any[]) => columns.map(({ key, shown }) => ({ key, shown }));
/** The columns as they are now, with some hidden and some moved to the front. */
const arranged = async (page: string, hide: string[], first: string[] = []) => {
  const { columns, version } = await pageOf(page), all = plain(columns).map((column) => ({ ...column, shown: !hide.includes(column.key) && column.shown }));
  return { version, columns: [...first.map((key) => all.find((column) => column.key === key)!), ...all.filter(({ key }) => !first.includes(key))] };
};
const rows = (organizationId = orgA) => inOrg<any[]>(organizationId, (tx) => tx.pageLayout.findMany({ where: { organizationId }, orderBy: { page: "asc" } }));
const logs = () => inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { organizationId: orgA, recordType: "PageLayout" }, orderBy: { createdAt: "asc" } }));

test("Settings > Layouts: drafts, publishing and reset", async (t) => {
  t.after(async () => {
    for (const organizationId of [orgA, orgB])
      await inOrg(organizationId, async (tx) => {
        for (const model of ["pageLayout", "customFieldValue", "customField"]) await tx[model].deleteMany({ where: { organizationId } });
      });
  });
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.roleGrant.createMany({
        data: CONFIGURATION_PERMISSIONS.map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })),
        skipDuplicates: true,
      });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const { familyId } = await tx.refreshToken.findFirstOrThrow({ where: { userId: member.id }, select: { familyId: true } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
    });

  await t.test("every page starts with its original columns and no row in the database", async () => {
    const pages = await ok("admin", "GET", LAYOUTS);
    assert.deepEqual(pages.map(({ key }: any) => key), LAYOUT_PAGE_KEYS);
    assert.equal(pages.length, 10);
    for (const page of pages) {
      assert.deepEqual(page.columns.map(({ key, shown, isNew }: any) => [key, shown, isNew]), PAGE_LAYOUTS[page.key as keyof typeof PAGE_LAYOUTS].columns.map(({ key }) => [key, true, false]));
      assert.deepEqual([page.version, page.hasDraft, page.isPublished, page.publishedAt, page.publishedBy, page.draftLayout], [0, false, false, null, null, null]);
      assert.ok(page.columns.some(({ isFixed }: any) => isFixed), page.key);
    }
    assert.equal((await rows()).length, 0);
  });

  await t.test("who may see, save, publish and reset", async () => {
    const body = await arranged("students", ["phone"]);
    const changes = [["PUT", "draft", body], ["POST", "draft/discard", { version: 0 }], ["POST", "publish", { version: 0 }], ["POST", "reset", { version: 0 }]] as const;
    // No other role has the permissions, and a SAAS workspace does not know them, also not its admin.
    for (const who of ["accounts", "counsellor", "officer", "student"] as Who[]) {
      await refused(403, "FORBIDDEN", who, "GET", LAYOUTS);
      for (const [method, path, sent] of changes) await refused(403, "FORBIDDEN", who, method, `${LAYOUTS}/students/${path}`, sent);
    }
    await refused(403, "FORBIDDEN", "admin", "GET", LAYOUTS, undefined, SAAS);
    for (const [method, path, sent] of changes) await refused(403, "FORBIDDEN", "admin", method, `${LAYOUTS}/students/${path}`, sent, SAAS);
    assert.equal((await call(null, "GET", LAYOUTS)).status, 401);
    assert.equal((await rows()).length, 0);

    // Edit saves and discards drafts but cannot publish or reset. Publish is the other way round.
    await allow("counsellor", ["layouts:edit"]);
    await allow("accounts", ["layouts:publish"]);
    let { version } = await ok("counsellor", "PUT", `${LAYOUTS}/students/draft`, body);
    for (const action of ["publish", "reset"]) await refused(403, "FORBIDDEN", "counsellor", "POST", `${LAYOUTS}/students/${action}`, { version });
    await refused(403, "FORBIDDEN", "accounts", "PUT", `${LAYOUTS}/students/draft`, { ...body, version });
    await refused(403, "FORBIDDEN", "accounts", "POST", `${LAYOUTS}/students/draft/discard`, { version });
    ({ version } = await ok("accounts", "POST", `${LAYOUTS}/students/publish`, { version }));
    assert.equal((await pageOf("students", "counsellor")).publishedBy, "accounts");
    await ok("accounts", "POST", `${LAYOUTS}/students/reset`, { version });

    // A permission for own or team records is not enough.
    await inOrg(orgA, (tx) => tx.userPermission.deleteMany({ where: { organizationId: orgA, userId: users.counsellor.id, permissionId: "layouts:edit" } }));
    await inOrg(orgA, (tx) => tx.roleGrant.create({ data: { id: randomUUID(), organizationId: orgA, role: "COUNSELLOR", permission: "layouts:edit", scope: "SELF" } }));
    await refused(403, "FORBIDDEN", "counsellor", "GET", LAYOUTS);
    await refused(403, "FORBIDDEN", "counsellor", "PUT", `${LAYOUTS}/students/draft`, { ...body, version: version + 1 });
  });

  await t.test("a draft, publishing and a reset, with who did it in the history", async () => {
    const before = (await logs()).length;
    const draft = await ok("admin", "PUT", `${LAYOUTS}/refunds/draft`, await arranged("refunds", ["totalFee"], ["status"]));
    assert.deepEqual([draft.version, draft.hasDraft, draft.isPublished], [1, true, false]);
    assert.deepEqual(draft.draftLayout, { order: ["status", "student", "paid", "amount", "dueNow", "dueAfter", "actions"], hidden: ["totalFee"], fields: [] });
    assert.equal((await rows()).find(({ page }) => page === "refunds").published, null);

    const published = await ok("admin", "POST", `${LAYOUTS}/refunds/publish`, { version: 1 });
    assert.deepEqual([published.version, published.hasDraft, published.isPublished, published.publishedBy], [2, false, true, "admin"]);
    assert.ok(Math.abs(Date.now() - Date.parse(published.publishedAt)) < 60_000);
    assert.deepEqual(plain(published.columns), plain(draft.columns));
    const [row] = (await rows()).filter(({ page }) => page === "refunds");
    assert.deepEqual([row.publishedById, row.draft], [users.admin.id, null]);

    // A discarded draft leaves the published layout alone.
    await ok("admin", "PUT", `${LAYOUTS}/refunds/draft`, await arranged("refunds", ["totalFee", "dueNow"]));
    const discarded = await ok("admin", "POST", `${LAYOUTS}/refunds/draft/discard`, { version: 3 });
    assert.deepEqual([discarded.hasDraft, discarded.isPublished, plain(discarded.columns)], [false, true, plain(published.columns)]);

    // A reset also removes the draft, and the version goes on.
    await ok("admin", "PUT", `${LAYOUTS}/refunds/draft`, await arranged("refunds", ["paid"]));
    const reset = await ok("admin", "POST", `${LAYOUTS}/refunds/reset`, { version: 5 });
    assert.deepEqual([reset.version, reset.hasDraft, reset.isPublished, reset.publishedAt, reset.publishedBy], [6, false, false, null, null]);
    assert.deepEqual(plain(reset.columns), PAGE_LAYOUTS.refunds.columns.map(({ key }) => ({ key, shown: true })));
    // Nothing is left to reset, discard or publish.
    assert.equal((await ok("admin", "POST", `${LAYOUTS}/refunds/reset`, { version: 6 })).version, 6);
    for (const path of ["publish", "draft/discard"]) await refused(409, "NO_DRAFT", "admin", "POST", `${LAYOUTS}/refunds/${path}`, { version: 6 });

    const entries = (await logs()).slice(before);
    assert.deepEqual(entries.map(({ action }) => action), ["layout.draft_saved", "layout.published", "layout.draft_saved", "layout.draft_discarded", "layout.draft_saved", "layout.reset"]);
    for (const entry of entries) assert.deepEqual([entry.actorUserId, entry.recordId, entry.metadata.page], [users.admin.id, "refunds", "Refunds"]);
    assert.deepEqual(entries[1].metadata.oldValue, null);
    assert.deepEqual(entries[1].metadata.newValue, { shown: ["Status", "Student", "Registration Paid", "Extra Amount", "Due Now", "Due After Refund", "Action"], hidden: ["Total Fee"] });
    assert.deepEqual([entries[5].metadata.oldValue.hidden, entries[5].metadata.newValue], [["Total Fee"], null]);
  });

  await t.test("the server refuses what the screen does not offer", async () => {
    const good = await arranged("fees-receivable", []), save = (columns: unknown, version: unknown = 0) => ["admin", "PUT", `${LAYOUTS}/fees-receivable/draft`, { columns, version }] as const;
    // The name and the buttons of every page are always shown.
    for (const page of LAYOUT_PAGE_KEYS)
      for (const { key, ...column } of PAGE_LAYOUTS[page].columns)
        if ("fixed" in column) assert.match(await refused(400, "COLUMN_FIXED", "admin", "PUT", `${LAYOUTS}/${page}/draft`, { ...(await arranged(page, [key])) }), /always shown/);
    await refused(400, "VALIDATION_ERROR", ...save([...good.columns, good.columns[0]]));
    await refused(400, "VALIDATION_ERROR", ...save([]));
    await refused(400, "VALIDATION_ERROR", ...save(good.columns, -1));
    await refused(400, "VALIDATION_ERROR", "admin", "PUT", `${LAYOUTS}/fees-receivable/draft`, { columns: good.columns });
    await refused(400, "VALIDATION_ERROR", "admin", "PUT", `${LAYOUTS}/fees-receivable/draft`, { ...good, organizationId: orgB });
    await refused(409, "LAYOUT_CHANGED", ...save(good.columns.slice(1)));
    await refused(409, "LAYOUT_CHANGED", ...save([...good.columns.slice(1), { key: "#", shown: true }]));
    await refused(409, "LAYOUT_CHANGED", ...save([...good.columns.slice(1), { key: `field:${randomUUID()}`, shown: true }]));
    for (const page of ["batches", "constructor", "Leads"]) await refused(404, "NOT_FOUND", "admin", "POST", `${LAYOUTS}/${page}/publish`, { version: 0 });
    assert.equal((await rows()).some(({ page }) => page === "fees-receivable"), false);
  });

  await t.test("two people at once: the second one must load the latest version", async () => {
    const body = await arranged("payments", ["stage"]);
    await ok("admin", "PUT", `${LAYOUTS}/payments/draft`, body);
    for (const [method, path, sent] of [["PUT", "draft", body], ["POST", "draft/discard", { version: 0 }], ["POST", "publish", { version: 0 }], ["POST", "reset", { version: 0 }]] as const)
      assert.match(await refused(409, "LAYOUT_CHANGED", "admin", method, `${LAYOUTS}/payments/${path}`, sent), /Load the latest version/);
    // Really at the same moment, also for the first save of a page.
    for (const page of ["payments", "cancelled-students"]) {
      const now = await arranged(page, ["status", "phone"]);
      const results = await Promise.all(Array.from({ length: 5 }, () => call("admin", "PUT", `${LAYOUTS}/${page}/draft`, now)));
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409, 409, 409, 409], page);
    }
    assert.equal((await rows()).filter(({ page }) => page === "cancelled-students").length, 1);
    // A reset in between does not start the numbers again, so an old page still cannot publish.
    const { version } = await pageOf("payments");
    await ok("admin", "POST", `${LAYOUTS}/payments/reset`, { version });
    await ok("admin", "PUT", `${LAYOUTS}/payments/draft`, await arranged("payments", ["amount"]));
    await refused(409, "LAYOUT_CHANGED", "admin", "POST", `${LAYOUTS}/payments/publish`, { version });
  });

  await t.test("each organization has its own layouts", async () => {
    const mine = JSON.stringify(await rows());
    assert.ok((await ok("foreignAdmin", "GET", LAYOUTS)).every(({ version, hasDraft, isPublished }: any) => version === 0 && !hasDraft && !isPublished));
    const own = await pageOf("payments", "foreignAdmin");
    await ok("foreignAdmin", "PUT", `${LAYOUTS}/payments/draft`, { columns: plain(own.columns).map((column) => ({ ...column, shown: column.key !== "date" })), version: 0 });
    await ok("foreignAdmin", "POST", `${LAYOUTS}/payments/publish`, { version: 1 });
    assert.equal(JSON.stringify(await rows()), mine);
    assert.equal((await rows(orgB)).length, 1);
    // The database keeps them apart too: one row for each page, and none of another organization.
    const row = { organizationId: orgB, page: "payments" };
    await assert.rejects(inOrg(orgB, (tx) => tx.pageLayout.create({ data: row })), /Unique constraint/);
    await assert.rejects(inOrg(orgA, (tx) => tx.pageLayout.create({ data: { ...row, page: "leads" } })), /row-level security|policy/i);
    assert.equal(await inOrg(orgA, (tx) => tx.pageLayout.count({ where: { organizationId: orgB } })), 0);
  });

  await t.test("new, deleted and restored custom fields", async () => {
    const add = async (label: string) => (await ok("admin", "POST", LEAD_FIELDS, { label, type: "TEXT" })).fields.find((field: any) => field.label === label).id as string;
    const city = await add("Hometown"), key = `field:${city}`;
    const column = async (wanted = key) => (await pageOf("leads")).columns.find((item: any) => item.key === wanted);
    // Hidden at first, also before anything is saved.
    assert.deepEqual(await column(), { key, shown: false, isNew: false, label: "Hometown", isFixed: false, isCustom: true });
    const { columns, version } = await pageOf("leads");
    const list = plain(columns).filter((item) => item.key !== key);
    list.splice(1, 0, { key, shown: true });
    await ok("admin", "PUT", `${LAYOUTS}/leads/draft`, { columns: list, version });
    const { columns: saved } = await ok("admin", "POST", `${LAYOUTS}/leads/publish`, { version: version + 1 });
    assert.deepEqual(saved.slice(0, 3).map((item: any) => item.key), ["name", key, "phone"]);

    const second = await add("Hobby");
    assert.deepEqual([(await column(`field:${second}`)).shown, (await column(`field:${second}`)).isNew], [false, true]);
    // The screen was open before the field was added.
    await refused(409, "LAYOUT_CHANGED", "admin", "PUT", `${LAYOUTS}/leads/draft`, { columns: list, version: version + 2 });

    // With values it is only hidden, so a restore puts the column back in its place.
    await inOrg(orgA, async (tx) => {
      const { id: leadId } = await tx.lead.findFirstOrThrow({ where: { organizationId: orgA }, select: { id: true } });
      await tx.customFieldValue.create({ data: { organizationId: orgA, fieldId: city, leadId, value: "Agra" } });
    });
    await ok("admin", "DELETE", `${LEAD_FIELDS}/${city}`);
    assert.equal(await column(), undefined);
    await ok("admin", "POST", `${LEAD_FIELDS}/${city}/restore`);
    const back = (await pageOf("leads")).columns;
    assert.deepEqual([back[1].key, back[1].shown], [key, true]);
    await ok("admin", "DELETE", `${LEAD_FIELDS}/${second}`);
    assert.equal(await column(`field:${second}`), undefined);
  });

  await t.test("a damaged layout in the database counts as none, and can be replaced", async () => {
    for (const broken of [5, {}, [], [{ key: 1 }], ["name"], [{ key: "name" }]])
      for (const column of ["draft", "published"] as const) {
        await inOrg(orgA, (tx) => tx.pageLayout.updateMany({ where: { organizationId: orgA, page: "leads" }, data: { [column]: broken } }));
        assert.equal((await call("admin", "GET", LAYOUTS)).status, 200, JSON.stringify(broken));
      }
    const page = await pageOf("leads");
    assert.deepEqual([page.hasDraft, page.isPublished, page.publishedBy], [false, false, null]);
    await ok("admin", "PUT", `${LAYOUTS}/leads/draft`, { columns: plain(page.columns), version: page.version });
    assert.equal((await ok("admin", "POST", `${LAYOUTS}/leads/publish`, { version: page.version + 1 })).isPublished, true);
  });
});

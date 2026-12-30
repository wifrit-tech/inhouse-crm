import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const appUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
assert.ok(appUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
assert.ok(migrationUrl?.includes("/crm_permissions_test"), "MIGRATION_DATABASE_URL must target crm_permissions_test");

const { accessToken } = await import("../../lib/tokens.js");
const { runWithTenant, tenantPrisma, prisma } = await import("../../lib/prisma.js");
const { authRouter } = await import("../auth/routes.js");
const { employeeDirectoryRouter } = await import("./routes.js");
const { rolesRouter } = await import("../roles/routes.js");
const { studentStaffRouter } = await import("../student/staff-routes.js");
const { withTenant } = await import("../../middleware/with-tenant.js");
const { withLeadPermission } = await import("../leads/auth.js");

const migrationClient = new PrismaClient({ adapter: new PrismaPg({ connectionString: migrationUrl }) });
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/api/auth", authRouter);
app.use("/api/organization/employees", employeeDirectoryRouter);
app.use("/api/roles", rolesRouter);
app.use("/api/organization/students", studentStaffRouter);
app.get("/api/test/leads", withLeadPermission("leads:read"), (req, res) => res.json({ scope: req.recordScope }));
app.get("/api/test/users", withTenant("users:manage"), (_req, res) => res.json({ allowed: true }));
app.get("/api/test/export", withLeadPermission("leads:export"), (req, res) => res.json({ allowed: true, scope: req.recordScope }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ error: error instanceof Error ? error.stack : "UNKNOWN" });
});

const orgA = randomUUID();
const orgB = randomUUID();
const customRoleId = randomUUID();
const ids = {
  admin: randomUUID(), admin2: randomUUID(), employee: randomUUID(), nonAdmin: randomUUID(), customEmployee: randomUUID(), foreignAdmin: randomUUID(), student: randomUUID(),
};
const families = new Map<string, string>();
const tokens = new Map<string, string>();
let baseUrl = "";
let server: ReturnType<typeof app.listen>;

const createUser = async (tx: PrismaClient, organizationId: string, id: string, email: string, role: "CRM_ORGANIZATION_ADMIN" | "ADMISSION" | "COUNSELLOR" | "STUDENT") => {
  await tx.user.create({ data: { id, organizationId, email, name: email, role, status: "ACTIVE", mustChangePassword: false } });
  const familyId = randomUUID();
  families.set(id, familyId);
  await tx.refreshToken.create({ data: { id: randomUUID(), userId: id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60 * 60_000) } });
  tokens.set(id, accessToken({ userId: id, organizationId, role, sessionId: familyId }));
};

const setupOrganization = async (organizationId: string, slug: string, users: Array<{ id: string; email: string; role: "CRM_ORGANIZATION_ADMIN" | "ADMISSION" | "COUNSELLOR" | "STUDENT" }>) => {
  await migrationClient.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
    await tx.organization.create({ data: { id: organizationId, name: slug, slug, workspaceType: "SAAS" } });
    for (const user of users) await createUser(tx as unknown as PrismaClient, organizationId, user.id, user.email, user.role);
    await tx.roleGrant.createMany({ data: [
      { id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission: "users:manage", scope: "ALL" },
      { id: randomUUID(), organizationId, role: "ADMISSION", permission: "leads:read", scope: "SELF" },
      { id: randomUUID(), organizationId, role: "COUNSELLOR", permission: "leads:export", scope: "TEAM" },
      { id: randomUUID(), organizationId, role: "COUNSELLOR", permission: "leads:read", scope: "SELF" },
    ] });
  });
};

const request = async (userId: string, path: string, method = "GET", body?: unknown) => fetch(`${baseUrl}${path}`, {
  method,
  headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(userId)!)}`, ...(body ? { "Content-Type": "application/json" } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

test("user permissions API, role grant cleanup, and RLS integration", async (t) => {
  assert.ok((await migrationClient.$queryRaw<Array<{ rolcreatedb: boolean }>>`SELECT rolcreatedb FROM pg_roles WHERE rolname=current_user`)[0]?.rolcreatedb);
  await setupOrganization(orgA, `perm-test-${orgA}`, [
    { id: ids.admin, email: `${ids.admin}@test.invalid`, role: "CRM_ORGANIZATION_ADMIN" },
    { id: ids.admin2, email: `${ids.admin2}@test.invalid`, role: "CRM_ORGANIZATION_ADMIN" },
    { id: ids.employee, email: `${ids.employee}@test.invalid`, role: "COUNSELLOR" },
    { id: ids.nonAdmin, email: `${ids.nonAdmin}@test.invalid`, role: "COUNSELLOR" },
    { id: ids.customEmployee, email: `${ids.customEmployee}@test.invalid`, role: "ADMISSION" },
    { id: ids.student, email: `${ids.student}@test.invalid`, role: "STUDENT" },
  ]);
  await setupOrganization(orgB, `perm-test-${orgB}`, [
    { id: ids.foreignAdmin, email: `${ids.foreignAdmin}@test.invalid`, role: "CRM_ORGANIZATION_ADMIN" },
  ]);
  await migrationClient.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgA}, true)`;
    await tx.customRole.create({ data: { id: customRoleId, organizationId: orgA, name: "Permission Test Department", code: `pt_${customRoleId.slice(0, 8)}` } });
    await tx.customRoleGrant.createMany({ data: [
      { id: randomUUID(), customRoleId, permission: "leads:read", scope: "ALL" },
      { id: randomUUID(), customRoleId, permission: "users:manage", scope: "ALL" },
    ] });
  });
  server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;

  await t.test("student sessions are denied directly by staff student APIs", async () => {
    for (const path of ["/api/organization/students", "/api/organization/employees", "/api/test/users", "/api/test/leads"]) {
      const response = await request(ids.student, path);
      assert.equal(response.status, 403, path);
    }
  });

  await t.test("migration default leaves users in inherit mode", async () => {
    const defaults = await prisma.$queryRaw<Array<{ column_default: string | null }>>`
      SELECT column_default FROM information_schema.columns
      WHERE table_schema='public' AND table_name='User' AND column_name='permissionMode'
    `;
    assert.match(defaults[0]?.column_default ?? "", /INHERIT/);
    const employee = await runWithTenant(orgA, async () => await tenantPrisma.user.findFirst({ where: { id: ids.employee, organizationId: orgA }, select: { permissionMode: true } }));
    assert.equal(employee?.permissionMode, "INHERIT");
    const profile = await request(ids.employee, "/api/auth/me");
    assert.equal(profile.status, 200, await profile.clone().text());
    const json = await profile.json() as { permissions: Record<string, string> };
    assert.equal(json.permissions["leads:read"], "SELF");
  });

  await t.test("RLS is active for crm_app and normal auth and lead requests work", async () => {
    const role = (await prisma.$queryRaw<Array<{ rolsuper: boolean; rolbypassrls: boolean; owns_user: boolean }>>`
      SELECT r.rolsuper, r.rolbypassrls,
        EXISTS (SELECT 1 FROM pg_class c WHERE c.relkind='r' AND c.relname='User' AND c.relowner=r.oid) AS owns_user
      FROM pg_roles r WHERE r.rolname=current_user
    `)[0];
    assert.deepEqual(role, { rolsuper: false, rolbypassrls: false, owns_user: false });
    const hidden = await runWithTenant(orgA, () => prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${orgA}, true)`;
      return tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "User" WHERE id=${ids.foreignAdmin}`;
    }));
    assert.deepEqual(hidden, []);
    const profile = await request(ids.employee, "/api/auth/me");
    assert.equal(profile.status, 200, await profile.clone().text());
    const lead = await request(ids.employee, "/api/test/leads");
    assert.equal(lead.status, 200);
    assert.equal((await lead.json() as { scope: string }).scope, "SELF");
  });

  await t.test("removal override, immediate effect, reset, and audit", async () => {
    const loaded = await request(ids.admin, `/api/organization/employees/${ids.employee}/permissions`);
    assert.equal(loaded.status, 200);
    const loadedData = (await loaded.json() as { data: { employee: { name: string }; permissions: Array<{ permission: string }>; allowed: string[] } }).data;
    const changed = await request(ids.admin, `/api/organization/employees/${ids.employee}/permissions`, "PUT", { enabled: ["leads:read", "leads:export", "users:manage"] });
    assert.equal(changed.status, 200, await changed.clone().text());
    const changedBody = await changed.json() as { data: { employee: { name: string }; allowed: string[] } };
    assert.equal(changedBody.data.employee.name, `${ids.employee}@test.invalid`);
    assert.deepEqual(Object.keys(changedBody.data).sort(), Object.keys(loadedData).sort());
    assert.deepEqual(changedBody.data.allowed, ["users:manage"]);
    const first = await request(ids.employee, "/api/test/leads");
    assert.equal(first.status, 200);
    assert.equal((await request(ids.employee, "/api/test/users")).status, 200);
    assert.equal((await request(ids.nonAdmin, "/api/test/users")).status, 403);
    assert.equal((await request(ids.nonAdmin, "/api/test/export")).status, 200);
    const me = await request(ids.employee, "/api/auth/me");
    assert.equal((await me.json() as { permissions: Record<string, string> }).permissions["users:manage"], "ALL");
    const audit = await runWithTenant(orgA, async () => await tenantPrisma.auditLog.findFirst({ where: { organizationId: orgA, actorUserId: ids.admin, recordId: ids.employee, action: "USER_PERMISSIONS_CHANGED" }, orderBy: { createdAt: "desc" } }));
    assert.ok(audit);
    assert.deepEqual((audit.metadata as { newValue: Array<{ permissionId: string; effect: string }> }).newValue, [{ permissionId: "users:manage", effect: "ALLOW" }]);
    const reset = await request(ids.admin, `/api/organization/employees/${ids.employee}/permissions`, "PUT", { enabled: [], reset: true });
    assert.equal(reset.status, 200);
    assert.equal((await reset.json() as { data: { employee: { name: string } } }).data.employee.name, `${ids.employee}@test.invalid`);
    assert.equal((await request(ids.employee, "/api/test/leads")).status, 200);
    assert.equal((await request(ids.employee, "/api/test/users")).status, 403);
    const overrides = await runWithTenant(orgA, async () => await tenantPrisma.userPermission.findMany({ where: { organizationId: orgA, userId: ids.employee } }));
    assert.deepEqual(overrides, []);
  });

  await t.test("removing Counsellor export affects only that employee and reset restores it", async () => {
    const before = await runWithTenant(orgA, async () => await tenantPrisma.roleGrant.findUnique({ where: { organizationId_role_permission: { organizationId: orgA, role: "COUNSELLOR", permission: "leads:export" } } }));
    assert.equal(before?.scope, "TEAM");
    assert.equal((await request(ids.employee, "/api/test/export")).status, 200);
    assert.equal((await request(ids.nonAdmin, "/api/test/export")).status, 200);
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.employee}/permissions`, "PUT", { enabled: ["leads:read"] })).status, 200);
    assert.equal((await request(ids.employee, "/api/test/export")).status, 403);
    assert.equal((await request(ids.nonAdmin, "/api/test/export")).status, 200);
    const stillSame = await runWithTenant(orgA, async () => await tenantPrisma.roleGrant.findUnique({ where: { organizationId_role_permission: { organizationId: orgA, role: "COUNSELLOR", permission: "leads:export" } } }));
    assert.equal(stillSame?.scope, "TEAM");
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.employee}/permissions`, "PUT", { enabled: [], reset: true })).status, 200);
    const noOverride = await runWithTenant(orgA, async () => await tenantPrisma.userPermission.findFirst({ where: { organizationId: orgA, userId: ids.employee, permissionId: "leads:export" } }));
    assert.equal(noOverride, null);
    const scopePreserved = await request(ids.employee, "/api/test/export");
    assert.equal((await scopePreserved.json() as { scope: string }).scope, "TEAM");
    assert.equal((await request(ids.employee, "/api/test/export")).status, 200);
  });

  await t.test("non-admin, self-edit, admin-custom, and cross-organization requests are denied", async () => {
    assert.equal((await request(ids.nonAdmin, `/api/organization/employees/${ids.employee}/permissions`, "PUT", { enabled: ["leads:read"] })).status, 403);
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.admin}/permissions`, "PUT", { enabled: [] })).status, 403);
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.admin2}/permissions`, "PUT", { enabled: [] })).status, 403);
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.foreignAdmin}/permissions`)).status, 404);
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.foreignAdmin}/permissions`, "PUT", { enabled: [] })).status, 404);
  });

  await t.test("department removal deletes only current-department selections and re-add does not restore", async () => {
    const customRoleResponse = await request(ids.admin, `/api/roles/${customRoleId}/users/${ids.customEmployee}`, "PUT", {});
    assert.equal(customRoleResponse.status, 200);
    const shown = await request(ids.admin, `/api/organization/employees/${ids.customEmployee}/permissions`);
    const effective = (await shown.json() as { data: { permissions: Array<{ permission: string; effective: boolean }> } }).data.permissions.filter((item) => item.effective).map((item) => item.permission);
    assert.deepEqual(effective.sort(), ["leads:read", "users:manage"]);
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.customEmployee}/permissions`, "PUT", { enabled: [] })).status, 200);
    const grants = [{ permission: "users:manage", scope: "ALL" }];
    assert.equal((await request(ids.admin, "/api/roles/ADMISSION/grants", "PUT", { grants })).status, 200);
    const deleted = await runWithTenant(orgA, async () => await tenantPrisma.userPermission.findMany({ where: { organizationId: orgA, userId: ids.employee } }));
    assert.deepEqual(deleted, []);
    const unaffected = await runWithTenant(orgA, async () => await tenantPrisma.userPermission.findMany({ where: { organizationId: orgA, userId: ids.customEmployee } }));
    assert.deepEqual(unaffected.map((row) => `${row.permissionId}:${row.effect}`).sort(), ["leads:read:DENY", "users:manage:DENY"]);
    assert.equal((await request(ids.customEmployee, "/api/test/leads")).status, 403);
    assert.equal((await request(ids.admin, "/api/roles/ADMISSION/grants", "PUT", { grants: [{ permission: "users:manage", scope: "ALL" }, { permission: "leads:read", scope: "SELF" }] })).status, 200);
    assert.equal((await request(ids.customEmployee, "/api/test/leads")).status, 403);
    const retainedOverride = await runWithTenant(orgA, async () => await tenantPrisma.userPermission.findFirst({ where: { organizationId: orgA, userId: ids.customEmployee, permissionId: "leads:read" } }));
    assert.equal(retainedOverride?.effect, "DENY");
  });

  await t.test("department changes reset custom mode and selection", async () => {
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.employee}/permissions`, "PUT", { enabled: ["leads:export"] })).status, 200);
    assert.equal((await request(ids.admin, `/api/roles/${customRoleId}/users/${ids.employee}`, "PUT", {})).status, 200);
    const state = await runWithTenant(orgA, async () => await tenantPrisma.user.findFirst({ where: { id: ids.employee, organizationId: orgA }, select: { customRoleId: true, permissionMode: true, customPermissions: { select: { permissionId: true } } } }));
    assert.equal(state?.customRoleId, customRoleId);
    assert.equal(state?.permissionMode, "INHERIT");
    assert.deepEqual(state?.customPermissions, []);
  });

  await t.test("custom role deactivate/reactivate never widens selected access", async () => {
    assert.equal((await request(ids.admin, `/api/organization/employees/${ids.employee}/permissions`, "PUT", { enabled: ["leads:export"] })).status, 200);
    assert.equal((await request(ids.employee, "/api/test/leads")).status, 403);
    assert.equal((await request(ids.admin, `/api/roles/${customRoleId}`, "PATCH", { active: false })).status, 200);
    assert.equal((await request(ids.employee, "/api/test/users")).status, 403);
    assert.equal((await request(ids.admin, `/api/roles/${customRoleId}`, "PATCH", { active: true })).status, 200);
    assert.equal((await request(ids.employee, "/api/test/users")).status, 403);
    const override = await runWithTenant(orgA, async () => await tenantPrisma.userPermission.findFirst({ where: { organizationId: orgA, userId: ids.employee, permissionId: "leads:read" } }));
    assert.equal(override?.effect, "DENY");
  });

  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await migrationClient.$disconnect();
  await prisma.$disconnect();
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { admissionRoleApiBoundary }, { withTenant }, { listAdmissionColleges }] = await Promise.all([
  import("../lib/tokens.js"),
  import("./admission-role-boundary.js"),
  import("./with-tenant.js"),
  import("../modules/admissions/service.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

test("Admission users are restricted despite broad grants; assigned colleges remain scoped and other roles pass", async () => {
  const organizationId = randomUUID();
  const orgSlug = `admission-boundary-${organizationId}`;
  const ids = { admin: randomUUID(), admissionA: randomUUID(), admissionB: randomUUID(), counsellor: randomUUID() };
  const collegeA = randomUUID();
  const collegeB = randomUUID();
  const tokens = new Map<string, string>();
  const roles = [
    { id: ids.admin, email: `${ids.admin}@test.invalid`, role: "CRM_ORGANIZATION_ADMIN" },
    { id: ids.admissionA, email: `${ids.admissionA}@test.invalid`, role: "ADMISSION" },
    { id: ids.admissionB, email: `${ids.admissionB}@test.invalid`, role: "ADMISSION" },
    { id: ids.counsellor, email: `${ids.counsellor}@test.invalid`, role: "COUNSELLOR" },
  ] as const;
  const app = express();
  app.use(cookieParser());
  app.use("/api", admissionRoleApiBoundary);
  app.get("/api/organization/admissions/colleges", withTenant(), async (req, res, next) => {
    try {
      const auth = (req as express.Request & { auth: { organizationId: string; userId: string } }).auth;
      res.json(await listAdmissionColleges(auth.organizationId, auth.userId));
    } catch (error) { next(error); }
  });
  app.get("/api/crm/leads", (_req, res) => res.sendStatus(200));
  app.get("/api/organization/students", (_req, res) => res.sendStatus(200));
  app.get("/api/organization/payments", (_req, res) => res.sendStatus(200));
  const server = app.listen(0);
  try {
    await client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
      await tx.organization.create({ data: { id: organizationId, name: orgSlug, slug: orgSlug, workspaceType: "SAAS" } });
      for (const user of roles) {
        await tx.user.create({ data: { id: user.id, organizationId, email: user.email, name: user.email, role: user.role, status: "ACTIVE", mustChangePassword: false } });
        const familyId = randomUUID();
        tokens.set(user.id, accessToken({ userId: user.id, organizationId, role: user.role, sessionId: familyId }));
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60 * 60_000) } });
      }
      await tx.college.createMany({ data: [
        { id: collegeA, organizationId, name: "Boundary College A", city: "A", country: "Test" },
        { id: collegeB, organizationId, name: "Boundary College B", city: "B", country: "Test" },
      ] });
      await tx.employeeCollegeAccess.createMany({ data: [
        { organizationId, employeeId: ids.admissionA, collegeId: collegeA },
        { organizationId, employeeId: ids.admissionB, collegeId: collegeB },
      ] });
      await tx.roleGrant.createMany({ data: [
        { id: randomUUID(), organizationId, role: "ADMISSION", permission: "applications:read", scope: "ALL" },
        { id: randomUUID(), organizationId, role: "ADMISSION", permission: "applications:manage", scope: "ALL" },
        { id: randomUUID(), organizationId, role: "ADMISSION", permission: "colleges:read", scope: "ALL" },
        { id: randomUUID(), organizationId, role: "ADMISSION", permission: "students:write", scope: "ALL" },
        { id: randomUUID(), organizationId, role: "ADMISSION", permission: "leads:read", scope: "ALL" },
        { id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission: "applications:manage", scope: "ALL" },
        { id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission: "colleges:read", scope: "ALL" },
      ] });
    });

    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = (userId: string, path: string) => fetch(`http://127.0.0.1:${address.port}${path}`, { headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(userId)!)}` } });
    for (const userId of [ids.admissionA, ids.admissionB]) {
      assert.equal((await request(userId, "/api/crm/leads")).status, 403);
      assert.equal((await request(userId, "/api/organization/students")).status, 403);
      assert.equal((await request(userId, "/api/organization/payments")).status, 403);
    }
    const aColleges = await request(ids.admissionA, "/api/organization/admissions/colleges");
    const bColleges = await request(ids.admissionB, "/api/organization/admissions/colleges");
    assert.equal(aColleges.status, 200);
    assert.equal(bColleges.status, 200);
    assert.deepEqual((await aColleges.json() as Array<{ id: string }>).map(({ id }) => id), [collegeA]);
    assert.deepEqual((await bColleges.json() as Array<{ id: string }>).map(({ id }) => id), [collegeB]);
    assert.equal((await request(ids.admin, "/api/crm/leads")).status, 200);
    assert.equal((await request(ids.admin, "/api/organization/admissions/colleges")).status, 200);
    assert.equal((await request(ids.counsellor, "/api/crm/leads")).status, 200);
    assert.equal((await request(ids.counsellor, "/api/organization/students")).status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
      await tx.organization.delete({ where: { id: organizationId } }).catch(() => undefined);
    });
    await client.$disconnect();
  }
});

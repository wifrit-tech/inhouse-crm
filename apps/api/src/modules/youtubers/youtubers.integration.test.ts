import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { errorHandler }, { youTuberPortalRouter, youTuberRouter }, { employeeDirectoryRouter }, { crmLeadRouter }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/errors.js"),
  import("./routes.js"),
  import("../employees/routes.js"),
  import("../leads/crm-routes.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

// SAAS here because only one INTERNAL workspace can exist, so these cases cover refusals and tenant isolation.
test("YouTuber logins are kept out of staff APIs, and other workspaces cannot manage them", async () => {
  const organizationId = randomUUID();
  const ids = { admin: randomUUID(), employee: randomUUID(), youTuber: randomUUID() };
  const roles = [
    [ids.admin, "CRM_ORGANIZATION_ADMIN"],
    [ids.employee, "SALES_REPRESENTATIVE"],
    [ids.youTuber, "YOUTUBER"],
  ] as const;
  const tokens = new Map<string, string>();
  await client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
    await tx.organization.create({ data: { id: organizationId, name: "YouTuber test", slug: `youtuber-${organizationId}`, workspaceType: "SAAS" } });
    for (const [id, role] of roles) {
      await tx.user.create({ data: { id, organizationId, email: `${id}@test.invalid`, name: role, role, status: "ACTIVE", mustChangePassword: false } });
      const familyId = randomUUID();
      await tx.refreshToken.create({ data: { id: randomUUID(), userId: id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
      tokens.set(id, accessToken({ userId: id, organizationId, role, sessionId: familyId }));
    }
    await tx.roleGrant.create({ data: { id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission: "users:manage", scope: "ALL" } });
    // Even a direct permission must not open staff APIs to a YouTuber.
    await tx.userPermission.createMany({ data: ["users:manage", "leads:read"].map((permissionId) => ({ organizationId, userId: ids.youTuber, permissionId, effect: "ALLOW" as const, grantedBy: ids.admin })) });
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/organization/youtubers", youTuberRouter);
  app.use("/api/youtuber", youTuberPortalRouter);
  app.use("/api/organization/employees", employeeDirectoryRouter);
  app.use("/api/crm/leads", crmLeadRouter);
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const get = (userId: string, path: string) =>
      fetch(`http://127.0.0.1:${address.port}${path}`, { headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(userId)!)}` } });

    for (const path of ["/api/organization/youtubers", "/api/organization/employees", "/api/crm/leads"])
      assert.equal((await get(ids.youTuber, path)).status, 403, path);
    assert.equal((await get(ids.employee, "/api/organization/youtubers")).status, 403);
    assert.equal((await get(ids.admin, "/api/organization/youtubers")).status, 403, "SAAS workspaces have no YouTubers");
    assert.equal((await get(ids.employee, "/api/youtuber/me/dashboard")).status, 403);

    const directory = await get(ids.admin, "/api/organization/employees");
    assert.equal(directory.status, 200);
    const { data } = (await directory.json()) as { data: Array<{ id: string }> };
    assert.equal(data.some(({ id }) => id === ids.youTuber), false, "a YouTuber is not an employee");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.$disconnect();
  }
});

test("a YouTuber's dashboard and status changes stay inside their own organization", async () => {
  const { listOwnStudents, setYouTuberActive, youTuberDashboard } = await import("./service.js");
  const { youTuberStudentDetail } = await import("./student-detail.js");
  const { changeOwnPassword, getOwnProfile, updateOwnProfile } = await import("./profile-service.js");
  const [orgA, orgB, userId, youTuberId] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
  const [ownLead, otherLead] = [randomUUID(), randomUUID()];
  const setup = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  try {
    for (const id of [orgA, orgB])
      await setup.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.organization_id', ${id}, true)`;
        await tx.organization.create({ data: { id, name: id, slug: `youtuber-${id}`, workspaceType: "SAAS" } });
        if (id !== orgA) return;
        await tx.user.create({ data: { id: userId, organizationId: id, email: `${userId}@test.invalid`, name: "Creator", role: "YOUTUBER", status: "ACTIVE", mustChangePassword: false } });
        await tx.youTuber.create({ data: { id: youTuberId, organizationId: id, name: "Creator", userId } });
        await tx.lead.create({ data: { id: ownLead, organizationId: id, ownerId: userId, name: "Own student", youTuberId } });
        await tx.lead.create({ data: { id: otherLead, organizationId: id, ownerId: userId, name: "Other student" } });
      });
    assert.equal((await youTuberDashboard({ organizationId: orgA, userId })).counts.total, 1);
    const students = (organizationId: string, search?: string) => listOwnStudents({ organizationId, userId }, { page: 1, limit: 10, search });
    assert.deepEqual((await students(orgA)).items.map(({ id }) => id), [ownLead]);
    assert.equal((await students(orgA, "OWN")).pagination.total, 1);
    assert.equal((await students(orgA, "Other student")).pagination.total, 0, "search must not reach other students");
    await assert.rejects(students(orgB), { status: 403 });
    assert.equal((await youTuberStudentDetail({ organizationId: orgA, userId }, ownLead)).name, "Own student");
    await assert.rejects(youTuberStudentDetail({ organizationId: orgA, userId }, otherLead), { status: 404 });
    await assert.rejects(youTuberStudentDetail({ organizationId: orgB, userId }, ownLead), { status: 404 });
    await assert.rejects(youTuberDashboard({ organizationId: orgB, userId }), { status: 403 });
    await assert.rejects(getOwnProfile({ organizationId: orgB, userId }), { status: 403 });
    // The email and password need the current password, which this login does not have.
    const details = { name: "Creator", email: `new-${userId}@test.invalid`, phone: "9000000901", stateId: "unused" };
    await assert.rejects(updateOwnProfile({ organizationId: orgA, userId }, details), { code: "PASSWORD_REQUIRED" });
    await assert.rejects(updateOwnProfile({ organizationId: orgA, userId }, { ...details, currentPassword: "wrong" }), { code: "INVALID_PASSWORD" });
    await assert.rejects(changeOwnPassword({ organizationId: orgA, userId, sessionId: randomUUID() }, { currentPassword: "wrong", newPassword: "Str0ng!pass" }), { code: "INVALID_PASSWORD" });
    await assert.rejects(setYouTuberActive({ organizationId: orgB, userId }, youTuberId, false), { status: 404 });
    await setYouTuberActive({ organizationId: orgA, userId }, youTuberId, false);
    await assert.rejects(youTuberDashboard({ organizationId: orgA, userId }), { status: 403 });
  } finally {
    await setup.$disconnect();
  }
});

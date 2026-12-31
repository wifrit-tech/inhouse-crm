import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { prisma, tenantTransaction }, { crmLeadRouter }, { createIntegrationLeadInTransaction }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("./crm-routes.js"),
  import("./service.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

const own = randomUUID();
const other = randomUUID();
const member = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
const admin = member(own, "CRM_ORGANIZATION_ADMIN");
/** May read leads but not change them. */
const reader = member(own, "SALES_REPRESENTATIVE");
const outsider = member(other, "CRM_ORGANIZATION_ADMIN");
type Member = ReturnType<typeof member>;
const members = [admin, reader, outsider];
const tokens = new Map<string, string>();

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/leads", crmLeadRouter);
const server = app.listen(0);

const call = async (who: Member, method: string, path: string, body?: unknown) => {
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/leads${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who.id)!)}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, json: await response.json() as any };
};
const newLead = async (data: Record<string, unknown> = {}) => {
  const id = randomUUID();
  const phone = `91${randomInt(7_000_000_000, 9_999_999_999)}`;
  await inOrg(own, (tx) => tx.lead.create({ data: { id, organizationId: own, ownerId: admin.id, assignedToId: admin.id, name: "Asha", phone, normalizedPhone: phone, ...data } }));
  return id;
};
/** What the lead details and the edit form show. */
const shown = async (id: string) => {
  const { status, json } = await call(admin, "GET", `/${id}`);
  assert.equal(status, 200, JSON.stringify(json));
  return { areaName: json.data.areaName, pincode: json.data.pincode };
};

before(async () => {
  for (const organizationId of [own, other])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `area-${organizationId}`, workspaceType: "SAAS" } });
      for (const user of members.filter((item) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: user.id, organizationId, email: `${user.id}@test.invalid`, name: user.role, role: user.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(user.id, accessToken({ userId: user.id, organizationId, role: user.role as never, sessionId: familyId }));
      }
      const grant = (role: string, permission: string) => ({ id: randomUUID(), organizationId, role, permission, scope: "ALL" });
      await tx.roleGrant.createMany({ data: [
        grant("CRM_ORGANIZATION_ADMIN", "leads:read"),
        grant("CRM_ORGANIZATION_ADMIN", "leads:update"),
        grant("CRM_ORGANIZATION_ADMIN", "leads:create"),
        grant("SALES_REPRESENTATIVE", "leads:read"),
      ] });
    });
});

const countryId = randomUUID();
const stateId = randomUUID();
// Another test running at the same time may have picked this state. Wait until it has cleaned up.
const removeCountry = async () => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await inOrg(own, async (tx) => {
        await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.deleteMany({ where: { id: countryId } });
      });
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
};

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [own, other])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      await tx.refreshToken.deleteMany({ where: { user: where } });
      for (const model of ["leadActivity", "leadFollowUp", "leadAssignment", "notification", "auditLog", "lead", "leadAssignmentCursor", "branchLeadAssignmentCursor", "branchArea", "branch", "roleGrant", "user"]) await tx[model].deleteMany({ where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  await removeCountry();
  await Promise.all([client.$disconnect(), prisma.$disconnect()]);
});

test("Pincode and Area / City can be added, changed and cleared", async () => {
  const id = await newLead();
  assert.deepEqual(await shown(id), { areaName: null, pincode: null });

  const added = await call(admin, "PATCH", `/${id}`, { areaName: " Andheri West ", pincode: " 400053 " });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  assert.deepEqual(await shown(id), { areaName: "Andheri West", pincode: "400053" });

  assert.equal((await call(admin, "PATCH", `/${id}`, { pincode: "400058" })).status, 200);
  assert.deepEqual(await shown(id), { areaName: "Andheri West", pincode: "400058" }, "the area is left alone");

  assert.equal((await call(admin, "PATCH", `/${id}`, { areaName: null, pincode: "" })).status, 200);
  assert.deepEqual(await shown(id), { areaName: null, pincode: null });
});

test("editing other details keeps the pincode and area, and the counsellor never changes", async () => {
  const id = await newLead({ pincode: "700001", city: "Kolkata" });
  assert.equal((await call(admin, "PATCH", `/${id}`, { name: "Asha Rao" })).status, 200);
  assert.deepEqual(await shown(id), { areaName: "Kolkata", pincode: "700001" });
  assert.equal((await call(admin, "PATCH", `/${id}`, { areaName: "Howrah", pincode: "711101" })).status, 200);
  const lead = await inOrg<any>(own, (tx) => tx.lead.findUnique({ where: { id }, select: { assignedToId: true, branchId: true } }));
  assert.deepEqual(lead, { assignedToId: admin.id, branchId: null });
});

test("an area matched from a branch is shown, and can be replaced or cleared without moving the lead", async () => {
  const branch = await inOrg<any>(own, async (tx) => {
    await tx.country.create({ data: { id: countryId, name: `Test ${countryId}`, isoCode: countryId.slice(0, 8) } });
    await tx.state.create({ data: { id: stateId, countryId, name: `Test ${stateId}`, stateCode: "ZX" } });
    const created = await tx.branch.create({ data: { organizationId: own, stateId, branchName: "Mumbai", branchCode: "1", branchNumber: 1 } });
    const area = await tx.branchArea.create({ data: { organizationId: own, branchId: created.id, name: "Bandra", normalizedName: "bandra" } });
    return { id: created.id, areaId: area.id };
  });
  for (const areaName of ["Khar", null]) {
    const id = await newLead({ branchId: branch.id, areaId: branch.areaId, stateId, countryId });
    assert.equal((await shown(id)).areaName, "Bandra");
    assert.equal((await call(admin, "PATCH", `/${id}`, { areaName })).status, 200);
    assert.equal((await shown(id)).areaName, areaName);
    const lead = await inOrg<any>(own, (tx) => tx.lead.findUnique({ where: { id }, select: { branchId: true } }));
    assert.equal(lead.branchId, branch.id);
  }
});

test("the Add Lead form keeps an area that matches no branch, and website leads do not", async () => {
  const input = { name: "Asha", source: "MANUAL" as const, purpose: "ADMISSION" as const, status: "NEW" as const };
  const phone = () => `+91${randomInt(7_000_000_000, 9_999_999_999)}`;
  const added = await call(admin, "POST", "", { ...input, phone: phone(), areaName: "Khar", pincode: "400052" });
  assert.equal(added.status, 201, JSON.stringify(added.json));
  assert.deepEqual(await shown(added.json.data.id), { areaName: "Khar", pincode: "400052" });

  const matched = await call(admin, "POST", "", { ...input, phone: phone(), areaName: "bandra" });
  assert.equal(matched.status, 201, JSON.stringify(matched.json));
  assert.equal((await shown(matched.json.data.id)).areaName, "Bandra", "a match still uses the branch area");
  const rows = await inOrg<any[]>(own, (tx) => tx.lead.findMany({ where: { id: { in: [added.json.data.id, matched.json.data.id] } }, select: { city: true, areaId: true }, orderBy: { createdAt: "asc" } }));
  assert.deepEqual([rows[0].city, rows[0].areaId, rows[1].city, Boolean(rows[1].areaId)], ["Khar", null, null, true]);

  const actor = { organizationId: own, userId: admin.id, scope: "ALL" as const, workspaceType: "SAAS" };
  const website = await tenantTransaction(own, (tx) => createIntegrationLeadInTransaction(tx, actor as never, { ...input, phone: phone(), areaName: "Khar" }));
  assert.equal((await shown(website.id)).areaName, null);
});

test("too long values, a user without leads:update and another organization are refused", async () => {
  const id = await newLead({ pincode: "700001", city: "Kolkata" });
  assert.equal((await call(admin, "PATCH", `/${id}`, { pincode: "1".repeat(17) })).status, 400);
  assert.equal((await call(admin, "PATCH", `/${id}`, { areaName: "a".repeat(161) })).status, 400);
  assert.equal((await call(reader, "PATCH", `/${id}`, { pincode: "1" })).status, 403);
  assert.equal((await call(outsider, "PATCH", `/${id}`, { pincode: "1" })).status, 404);
  assert.deepEqual(await shown(id), { areaName: "Kolkata", pincode: "700001" });
});

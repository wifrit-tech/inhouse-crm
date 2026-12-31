import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { branchRouter }, { errorHandler }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("./routes.js"),
  import("../../lib/errors.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
after(() => client.$disconnect());

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

// Another test running at the same time may have picked this state. Wait until it has cleaned up.
const removeCountry = async (organizationId: string, countryId: string) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await inOrg(organizationId, async (tx) => {
        await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.delete({ where: { id: countryId } });
      });
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
};

test("branch fields, filters, roles and organizations", async () => {
  const orgA = randomUUID();
  const orgB = randomUUID();
  const users = {
    admin: { id: randomUUID(), organizationId: orgA, role: "CRM_ORGANIZATION_ADMIN" },
    reader: { id: randomUUID(), organizationId: orgA, role: "ACCOUNTS" },
    outsider: { id: randomUUID(), organizationId: orgA, role: "BATCH" },
    foreignAdmin: { id: randomUUID(), organizationId: orgB, role: "CRM_ORGANIZATION_ADMIN" },
  } as const;
  type Who = keyof typeof users;
  const tokens = new Map<Who, string>();
  const types = { active: randomUUID(), inactive: randomUUID(), otherCategory: randomUUID(), foreign: randomUUID() };
  const legacyId = randomUUID();
  let countryId: string | undefined;

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/branches", branchRouter);
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    for (const organizationId of [orgA, orgB]) {
      await inOrg(organizationId, async (tx) => {
        await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `branches-${organizationId}`, workspaceType: "SAAS" } });
        for (const [name, user] of Object.entries(users)) {
          if (user.organizationId !== organizationId) continue;
          const familyId = randomUUID();
          await tx.user.create({ data: { id: user.id, organizationId, email: `${user.id}@test.invalid`, name, role: user.role, status: "ACTIVE", mustChangePassword: false } });
          await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
          tokens.set(name as Who, accessToken({ userId: user.id, organizationId, role: user.role as never, sessionId: familyId }));
        }
        await tx.roleGrant.createMany({ data: [
          { id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission: "branches:read", scope: "ALL" },
          { id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission: "branches:manage", scope: "ALL" },
          { id: randomUUID(), organizationId, role: "ACCOUNTS", permission: "branches:read", scope: "ALL" },
        ] });
      });
    }
    const [stateId, otherStateId] = await inOrg(orgA, async (tx) => {
      const country = await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } });
      countryId = country.id;
      const states = [];
      for (const stateCode of ["ZY", "ZZ"]) states.push(await tx.state.create({ data: { countryId: country.id, name: stateCode, stateCode } }));
      await tx.lookupValue.createMany({ data: [
        { id: types.active, organizationId: orgA, category: "branch_type", code: "COUNSELLOR", label: "Counsellor" },
        { id: types.inactive, organizationId: orgA, category: "branch_type", code: "OLD", label: "Old", isActive: false },
        { id: types.otherCategory, organizationId: orgA, category: "batch.status", code: "OPEN", label: "Open" },
      ] });
      // A branch from before these fields existed. Its number is high so new branches do not collide with it.
      await tx.branch.create({ data: { id: legacyId, organizationId: orgA, stateId: states[0].id, branchName: "Legacy", branchCode: "OLD-1", branchNumber: 900 } });
      return states.map(({ id }: { id: string }) => id) as [string, string];
    });
    await inOrg(orgB, (tx) => tx.lookupValue.create({ data: { id: types.foreign, organizationId: orgB, category: "branch_type", code: "COUNSELLOR", label: "Counsellor" } }));

    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const call = async (who: Who, path = "", method = "GET", body?: unknown) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/branches${path}`, {
        method,
        headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, json: await response.json() as any };
    };
    const titles = async (query: string, who: Who = "admin") => (await call(who, query)).json.data.items.map((item: { branchName: string }) => item.branchName);

    // The dropdown lists this organization's active types only.
    assert.deepEqual((await call("admin", "/reference-data")).json.data.branchTypes, [{ id: types.active, label: "Counsellor" }]);

    const input = { branchName: "Pune", stateId: otherStateId, address: "MG Road", city: "Pune", contactNumber: "9876543210", openingDate: "2024-02-29", branchTypeId: types.active };
    const created = await call("admin", "", "POST", { ...input, organizationId: orgB });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const id = created.json.data.id as string;
    assert.equal(created.json.data.organizationId, orgA);
    const [row] = (await call("admin", "?search=mg%20road")).json.data.items;
    assert.equal(row.openingDate.slice(0, 10), "2024-02-29");
    assert.equal(row.branchType.label, "Counsellor");
    assert.equal(row.state.id, otherStateId);

    // Types must be active, in the right category and from the same organization.
    for (const branchTypeId of [types.inactive, types.otherCategory, types.foreign])
      assert.equal((await call("admin", `/${id}`, "PUT", { branchTypeId })).status, 422, branchTypeId);

    // Search, filters and pagination.
    assert.deepEqual(await titles(""), ["Pune", "Legacy"]);
    assert.deepEqual(await titles("?search=900"), ["Legacy"]);
    assert.deepEqual(await titles(`?stateId=${otherStateId}`), ["Pune"]);
    const page = (await call("admin", "?limit=1&page=2")).json.data;
    assert.deepEqual([page.items.length, page.total, page.totalPages], [1, 2, 2]);

    // An older branch can be edited without filling the new fields.
    assert.equal((await call("admin", `/${legacyId}`, "PUT", { branchName: "Legacy", stateId, openingDate: "", branchTypeId: "" })).status, 200);

    // Clearing works, and a title already in use is refused, not a server error.
    const cleared = await call("admin", `/${id}`, "PUT", { city: "", openingDate: null });
    assert.deepEqual([cleared.json.data.city, cleared.json.data.openingDate, cleared.json.data.address], [null, null, "MG Road"]);
    assert.equal((await call("admin", `/${id}`, "PUT", { branchName: " legacy " })).status, 409);

    // People already on a team stay on it, whatever their role or status. New members are still checked.
    const team = { inactive: randomUUID(), counsellor: randomUUID() };
    await inOrg(orgA, async (tx) => {
      for (const [name, status] of [["inactive", "DISABLED"], ["counsellor", "ACTIVE"]] as const)
        await tx.user.create({ data: { id: team[name], organizationId: orgA, email: `${team[name]}@test.invalid`, name, role: "COUNSELLOR", status, mustChangePassword: false } });
    });
    for (const userId of [team.inactive, users.reader.id, users.foreignAdmin.id])
      assert.equal((await call("admin", `/${id}/team`, "PUT", { userIds: [userId] })).status, 400, "cannot be added");
    await inOrg(orgA, (tx) => tx.branchUser.createMany({ data: [team.inactive, users.reader.id].map((userId) => ({ organizationId: orgA, branchId: id, userId })) }));
    assert.equal((await call("admin", `/${id}/team`, "PUT", { userIds: [team.inactive, users.reader.id, team.counsellor] })).status, 200);
    assert.equal((await call("admin", `/${id}/team`)).json.data.length, 3);
    assert.equal((await call("reader", `/${id}/team`, "PUT", { userIds: [] })).status, 403);
    assert.equal((await call("foreignAdmin", `/${id}/team`, "PUT", { userIds: [] })).status, 404);

    // Deactivating keeps the row.
    assert.equal((await call("admin", `/${id}`, "PUT", { isActive: false })).status, 200);
    assert.deepEqual(await titles("?status=INACTIVE"), ["Pune"]);
    assert.deepEqual(await titles("?status=ACTIVE"), ["Legacy"]);

    // Wrong role.
    assert.deepEqual(await titles("", "reader"), ["Pune", "Legacy"]);
    assert.equal((await call("reader", "", "POST", { ...input, branchName: "Nope" })).status, 403);
    assert.equal((await call("reader", `/${id}`, "PUT", { isActive: true })).status, 403);
    assert.equal((await call("outsider")).status, 403);
    // Wrong organization.
    assert.deepEqual(await titles("", "foreignAdmin"), []);
    assert.equal((await call("foreignAdmin", `/${id}`, "PUT", { isActive: true })).status, 404);
    assert.equal((await inOrg<{ isActive: boolean } | null>(orgA, (tx) => tx.branch.findUnique({ where: { id } })))?.isActive, false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    for (const organizationId of [orgA, orgB])
      await inOrg(organizationId, async (tx) => {
        const where = { organizationId };
        for (const model of ["auditLog", "branchUser", "branch", "organizationBranchNumberCounter", "lookupValue", "roleGrant", "refreshToken", "user"])
          await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
        await tx.organization.deleteMany({ where: { id: organizationId } });
      });
    if (countryId) await removeCountry(orgA, countryId);
  }
});

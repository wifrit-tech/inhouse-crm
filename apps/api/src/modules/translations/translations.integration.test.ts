import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { translationRouter }, { errorHandler }, { prisma }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("./routes.js"),
  import("../../lib/errors.js"),
  import("../../lib/prisma.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const orgA = randomUUID(), orgB = randomUUID();
const user = (organizationId: string, role: string) => ({ id: randomUUID(), organizationId, role });
const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  officer: user(orgA, "ADMISSION"),
  counsellor: user(orgA, "COUNSELLOR"),
  student: user(orgA, "STUDENT"),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
const samara = randomUUID(), kazan = randomUUID(), translatorA = randomUUID(), translatorB = randomUUID();
const one = randomUUID(), two = randomUUID(), unpaid = randomUUID();
const appOne = randomUUID(), appOneSecond = randomUUID(), appTwo = randomUUID(), appUnpaid = randomUUID();
let countryId = "";

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

const app = express();
// The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL by default.
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", { get: () => req.headers["x-test-workspace"] ?? "INTERNAL", set: () => undefined });
  next();
});
app.use(express.json());
app.use(cookieParser());
app.use("/api/organization/translations", translationRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const request = (who: Who, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${address.port}/api/organization/translations${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
const call = async (...args: Parameters<typeof request>) => {
  const response = await request(...args);
  return { status: response.status, json: await response.json().catch(() => null) as any };
};
const ids = (result: { json: any }) => result.json.data.map(({ applicationId }: any) => applicationId).sort();

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["auditLog", "documentTranslation", "payment", "collegeApplication", "student", "branch", "college", "lookupValue", "roleGrant", "refreshToken", "user"])
        await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  // Another test running at the same time may have picked this state. Wait until it has cleaned up.
  for (let attempt = 1; countryId; attempt += 1)
    try {
      await inOrg(orgA, async (tx) => {
        await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.delete({ where: { id: countryId } });
      });
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  await client.$disconnect();
  await prisma.$disconnect();
});

test("the Document Translation module", async (t) => {
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `translations-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, member] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: member.id, organizationId, email: `${member.id}@test.invalid`, name, role: member.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: member.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: member.id, organizationId, role: member.role as never, sessionId: familyId }));
      }
      // Staff hold the permission here, to prove that only the Organization Admin gets in.
      await tx.roleGrant.createMany({ data: ["CRM_ORGANIZATION_ADMIN", "ADMISSION", "COUNSELLOR"].map((role) => ({ id: randomUUID(), organizationId, role, permission: "applications:manage", scope: "ALL" })) });
    });
  await inOrg(orgB, (tx) => tx.lookupValue.create({ data: { id: translatorB, organizationId: orgB, category: "translator", code: "SHP", label: "SHP" } }));
  await inOrg(orgA, async (tx) => {
    countryId = (await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } })).id;
    const state = await tx.state.create({ data: { countryId, name: `Test ${orgA}`, stateCode: "ZX" } });
    const branchId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `B-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    await tx.lookupValue.create({ data: { id: translatorA, organizationId: orgA, category: "translator", code: "AMINE", label: "AMINE" } });
    await tx.college.createMany({ data: [
      { id: samara, organizationId: orgA, name: "Samara University", city: "Samara", country: "Russia", collegeType: "SELF" },
      { id: kazan, organizationId: orgA, name: "Kazan University", city: "Kazan", country: "Kazakhstan" },
    ] });
    for (const [id, fullName, status] of [[one, "Asha One", "VERIFIED"], [two, "Ravi Two", "VERIFIED"], [unpaid, "Not Paid", "PENDING"]] as const) {
      await tx.student.create({ data: { id, organizationId: orgA, branchId, stateId: state.id, fullName, phone: "9000000000", dob: new Date("2005-01-01"), registrationNo: id, registrationId: id, registrationCompletedAt: status === "VERIFIED" ? new Date() : null } });
      await tx.payment.create({ data: { id: randomUUID(), organizationId: orgA, studentId: id, stage: "REGISTRATION", amount: 100, proofFileKey: "test.pdf", attemptNo: 1, status } });
    }
    for (const [id, studentId, collegeId, preference] of [[appOneSecond, one, kazan, 2], [appOne, one, samara, 1], [appTwo, two, kazan, 1], [appUnpaid, unpaid, samara, 1]] as const)
      await tx.collegeApplication.create({ data: { id, organizationId: orgA, studentId, collegeId, preference, slug: `translation-${id}` } });
  });
  const summary = async () => {
    const { eligible, pending, applied, received } = (await call("admin", "GET", "/summary")).json.data;
    return { eligible, pending, applied, received };
  };

  await t.test("only the Organization Admin of an INTERNAL workspace can use it", async () => {
    for (const who of ["officer", "counsellor", "student"] as const) {
      for (const path of ["", "/summary", "/reference-data", "/export?format=csv", `/${appOne}`]) assert.equal((await call(who, "GET", path)).status, 403, `${who} ${path}`);
      assert.equal((await call(who, "POST", "/apply", { applicationIds: [appOne], translatorId: translatorA })).status, 403, who);
      assert.equal((await call(who, "POST", "/receive", { applicationIds: [appOne] })).status, 403, who);
      assert.equal((await call(who, "POST", `/${appOne}/undo`, { from: "APPLIED" })).status, 403, who);
    }
    assert.equal((await call("admin", "GET", "", undefined, { "x-test-workspace": "SAAS" })).status, 403);
  });

  await t.test("the list holds paid students once, with their first college", async () => {
    const list = await call("admin", "GET", "");
    assert.equal(list.status, 200, JSON.stringify(list.json));
    assert.deepEqual(ids(list), [appOne, appTwo].sort());
    const row = list.json.data.find(({ applicationId }: any) => applicationId === appOne);
    assert.equal(row.college, "Samara University");
    assert.equal(row.status, "PENDING");
    assert.match(row.age, /^\d+Y \d+M \d+D$/);
    assert.deepEqual(await summary(), { eligible: 2, pending: 2, applied: 0, received: 0 });
  });

  await t.test("another organization sees nothing and can change nothing", async () => {
    assert.deepEqual((await call("foreignAdmin", "GET", "")).json.data, []);
    assert.equal((await call("foreignAdmin", "GET", `/${appOne}`)).status, 404);
    assert.equal((await call("foreignAdmin", "POST", "/apply", { applicationIds: [appOne], translatorId: translatorB })).status, 409);
    assert.equal((await call("foreignAdmin", "POST", `/${appOne}/undo`, { from: "APPLIED" })).status, 404);
    assert.equal((await call("admin", "POST", "/apply", { applicationIds: [appOne], translatorId: translatorB })).status, 400, "a translator of another organization");
  });

  await t.test("a student goes from pending to applied to received, and each step can be undone", async () => {
    for (const wrong of [appUnpaid, appOneSecond])
      assert.equal((await call("admin", "POST", "/apply", { applicationIds: [appOne, wrong], translatorId: translatorA })).status, 409);
    assert.deepEqual(await summary(), { eligible: 2, pending: 2, applied: 0, received: 0 }, "a refused request sends nobody");
    assert.equal((await call("admin", "POST", "/receive", { applicationIds: [appOne] })).status, 409, "not sent yet");
    const race = await Promise.all([1, 2].map(() => call("admin", "POST", "/apply", { applicationIds: [appOne], translatorId: translatorA })));
    assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
    assert.deepEqual(await summary(), { eligible: 2, pending: 1, applied: 1, received: 0 });
    assert.equal((await call("admin", "POST", "/receive", { applicationIds: [appOne] })).status, 200);
    assert.deepEqual(await summary(), { eligible: 2, pending: 1, applied: 0, received: 1 });
    assert.equal((await call("admin", "POST", `/${appOne}/undo`, { from: "APPLIED" })).status, 409, "the screen was out of date");
    assert.equal((await call("admin", "POST", `/${appOne}/undo`, { from: "RECEIVED" })).status, 200);
    assert.equal((await call("admin", "POST", `/${appOne}/undo`, { from: "APPLIED" })).status, 200);
    assert.deepEqual(await summary(), { eligible: 2, pending: 2, applied: 0, received: 0 });
    const { history } = (await call("admin", "GET", `/${appOne}`)).json.data;
    assert.equal(history.length, 4);
    assert.ok(history.every(({ actor }: any) => actor === "admin"));
  });

  await t.test("filters, sorting and exports are applied by the server", async () => {
    assert.equal((await call("admin", "POST", "/apply", { applicationIds: [appOne], translatorId: translatorA })).status, 200);
    const list = async (query: string) => ids(await call("admin", "GET", `?${query}`));
    assert.deepEqual(await list("search=asha"), [appOne]);
    assert.deepEqual(await list("statuses=PENDING"), [appTwo]);
    assert.deepEqual(await list("statuses=PENDING,APPLIED"), [appOne, appTwo].sort());
    assert.deepEqual(await list("collegeType=SELF"), [appOne]);
    assert.deepEqual(await list("collegeType=NOT_SET"), [appTwo]);
    assert.deepEqual(await list("countries=Kazakhstan"), [appTwo]);
    assert.deepEqual(await list(`translatorIds=${translatorA}`), [appOne]);
    assert.deepEqual(await list("sourceTypes=AGENT"), []);
    assert.deepEqual(await list("dateTo=2020-01-01"), []);
    for (const sort of ["leadId", "counsellor", "source", "branch", "age", "registrationId", "fullName", "fatherName", "country", "college", "translator", "status"])
      assert.equal((await call("admin", "GET", `?sort=${sort}&order=desc`)).status, 200, sort);
    const csv = await (await request("admin", "GET", "/export?format=csv&search=asha&columns=fullName,collegeType,translator")).text();
    assert.ok(csv.includes('"1","Asha One","Self","AMINE"'), csv);
  });
});

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import bcrypt from "bcrypt";
import cookieParser from "cookie-parser";
import express from "express";
import nodemailer from "nodemailer";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
process.env.EMPLOYEE_PASSWORD_KEY = randomBytes(32).toString("hex");
// No email leaves this test.
const mails: Array<{ to: string; subject: string; text: string }> = [];
let mailFails = false;
(nodemailer as any).createTransport = () => ({
  sendMail: async (mail: { to: string; subject: string; text: string }) => {
    if (mailFails) throw new Error(`Refused: ${mail.text}`);
    mails.push(mail);
    return { accepted: [mail.to] };
  },
});
const [{ accessToken, tokenHash }, { prisma, runWithTenant }, { errorHandler }, { employeeDirectoryRouter }, auth, { encryptEmployeePassword }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("../../lib/errors.js"),
  import("./routes.js"),
  import("../auth/service.js"),
  import("../../lib/employee-password.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

const own = randomUUID();
const saas = randomUUID();
const member = (organizationId: string, role: string, number: number | null = null) => ({ id: randomUUID(), organizationId, role, number });
const users = {
  admin: member(own, "CRM_ORGANIZATION_ADMIN", 1),
  admin2: member(own, "CRM_ORGANIZATION_ADMIN", 2),
  /** A counsellor who was also given users:manage. */
  manager: member(own, "COUNSELLOR", 3),
  counsellor: member(own, "COUNSELLOR", 4),
  /** Holds payments:verify, which the manager does not. */
  accounts: member(own, "ACCOUNTS", 5),
  leaver: member(own, "COUNSELLOR", 6),
  student: member(own, "STUDENT"),
  saasAdmin: member(saas, "CRM_ORGANIZATION_ADMIN"),
  saasStaff: member(saas, "SALES_REPRESENTATIVE"),
};
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
/** Without digits, so a search for an ID cannot match an email by chance. */
const emailOf = (id: string) => `${id.replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)]!)}@test.invalid`;
const invite = (organizationId: string, email: string, role: string) => runWithTenant(organizationId, () => auth.invite(organizationId, email, role as never, {}));
const branches = { north: randomUUID(), closed: randomUUID(), foreign: randomUUID() };
const countryId = randomUUID();
const stateId = randomUUID();
const PASSWORD = "Strong#Pass1";

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

// The database allows a single INTERNAL workspace, so the first test workspace is a SAAS one presented as INTERNAL.
const presented = (tx: any) => {
  const change = (model: string, methods: Record<string, (args: any) => Promise<unknown>>) =>
    new Proxy(tx[model], { get: (object, method: string) => methods[method] ?? object[method] });
  const models: Record<string, unknown> = {
    // Transactions inherit the replaced lookup below, so give them the real one back.
    $queryRaw: (...args: unknown[]) => originalQueryRaw.apply(tx, args),
    refreshToken: change("refreshToken", {
      findFirst: async (args) => {
        const row = await tx.refreshToken.findFirst(args);
        const user = Object.values(users).find(({ id }) => id === args.where.userId);
        if (row?.user?.organization && user?.organizationId === own) row.user.organization.workspaceType = "INTERNAL";
        return row;
      },
    }),
    user: change("user", {
      findFirst: async ({ where, ...rest }) => {
        const { organization, ...others } = where;
        return tx.user.findFirst({ where: where.organizationId === own ? others : where, ...rest });
      },
      findUnique: async (args) => {
        const row = await tx.user.findUnique(args);
        if (row?.organizationId === own && row.organization?.workspaceType) row.organization.workspaceType = "INTERNAL";
        return row;
      },
    }),
    organization: change("organization", {
      findUnique: async (args) => (args.where.id === own ? { workspaceType: "INTERNAL" } : tx.organization.findUnique(args)),
    }),
  };
  return new Proxy(tx, { get: (object, key: string) => models[key] ?? object[key] });
};
const originalTransaction = (prisma as any).$transaction;
const originalQueryRaw = (prisma as any).$queryRaw;
(prisma as any).$transaction = (run: any, options: any) =>
  originalTransaction.call(prisma, typeof run === "function" ? (tx: any) => run(presented(tx)) : run, options);
// The test database user may not call the lookup that finds an account's organization before sign-in.
let lookupOrganization = own;
(prisma as any).$queryRaw = async () => [{ organizationId: lookupOrganization }];

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/employees", employeeDirectoryRouter);
app.use(errorHandler);
const server = app.listen(0);

const call = async (who: Who, method: string, path: string, body?: unknown) => {
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/employees${path}`, {
    method,
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, json: JSON.parse(text) as any, text, headers: response.headers };
};
const list = async (query = "", who: Who = "admin") => {
  const { status, json } = await call(who, "GET", `/manage${query}`);
  assert.equal(status, 200, JSON.stringify(json));
  return json as { data: any[]; meta: any };
};
const numbers = async (query: string) => (await list(query)).data.map(({ employeeNumber }) => employeeNumber);
const row = (id: string, organizationId = own) => inOrg<any>(organizationId, (tx) => tx.user.findUnique({ where: { id }, include: { employeePassword: true, branchLinks: true } }));
const signIn = async (who: Who) => {
  const { id, organizationId, role } = users[who];
  const familyId = randomUUID();
  await inOrg(organizationId, (tx) => tx.refreshToken.create({ data: { id: randomUUID(), userId: id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } }));
  tokens.set(who, accessToken({ userId: id, organizationId, role: role as never, sessionId: familyId }));
};
/** A valid Add Employee form. */
const newEmployee = (changes: Record<string, unknown> = {}) => ({
  name: "Meera", email: emailOf(randomUUID()), phone: "9876500000", department: "role:COUNSELLOR", branchIds: [branches.north], password: PASSWORD, permissions: ["leads:read"], ...changes,
});
const overridesOf = async (userId: string) => (await inOrg<any[]>(own, (tx) => tx.userPermission.findMany({ where: { userId } }))).map(({ permissionId, effect }) => [permissionId, effect]).sort();
const link = async (userId: string, organizationId: string, type: string) => {
  const raw = randomBytes(48).toString("base64url");
  await inOrg(organizationId, (tx) => tx.authToken.create({ data: { userId, type, tokenHash: tokenHash(raw), expiresAt: new Date(Date.now() + 600_000) } }));
  return raw;
};
const audits = (action: string, recordId: string) => inOrg<any[]>(own, (tx) => tx.auditLog.findMany({ where: { action, recordId } }));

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

before(async () => {
  await inOrg(own, async (tx) => {
    await tx.country.create({ data: { id: countryId, name: `Test ${countryId}`, isoCode: countryId.slice(0, 8) } });
    await tx.state.create({ data: { id: stateId, countryId, name: `Test ${stateId}`, stateCode: "ZX" } });
  });
  for (const organizationId of [own, saas])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `employees-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, user] of Object.entries(users).filter(([, item]) => item.organizationId === organizationId))
        await tx.user.create({ data: { id: user.id, organizationId, email: emailOf(user.id), name, role: user.role, status: "ACTIVE", mustChangePassword: false, employeeNumber: user.number, passwordHash: "not-a-hash" } });
      const grant = (role: string, permission: string, scope = "ALL") => ({ id: randomUUID(), organizationId, role, permission, scope });
      await tx.roleGrant.createMany({ data: [
        grant("CRM_ORGANIZATION_ADMIN", "users:manage"),
        grant("CRM_ORGANIZATION_ADMIN", "leads:read"),
        grant("COUNSELLOR", "leads:read", "SELF"),
        grant("ACCOUNTS", "payments:verify"),
      ] });
      const branch = (id: string, branchNumber: number, isActive = true) => ({ id, organizationId, stateId, branchName: `Branch ${branchNumber}`, branchCode: String(branchNumber), branchNumber, isActive });
      await tx.branch.createMany({ data: organizationId === own ? [branch(branches.north, 1), branch(branches.closed, 2, false)] : [branch(branches.foreign, 1)] });
    });
  await inOrg(own, (tx) => tx.userPermission.create({ data: { id: randomUUID(), organizationId: own, userId: users.manager.id, permissionId: "users:manage", effect: "ALLOW", grantedBy: users.admin.id } }));
  for (const who of Object.keys(users) as Who[]) await signIn(who);
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  (prisma as any).$transaction = originalTransaction;
  (prisma as any).$queryRaw = originalQueryRaw;
  for (const organizationId of [own, saas])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      await tx.refreshToken.deleteMany({ where: { user: where } });
      await tx.authToken.deleteMany({ where: { user: where } });
      await tx.user.updateMany({ where, data: { managerId: null } });
      for (const model of ["leadFollowUp", "lead", "auditLog", "userPermission", "branchUser", "branch", "employeePassword", "organizationEmployeeNumberCounter", "roleGrant", "user", "customRole"])
        await tx[model].deleteMany({ where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  await removeCountry();
  await Promise.all([client.$disconnect(), prisma.$disconnect()]);
});

test("the list has staff only, in ID order, with search, filters and pages", async () => {
  const all = await list();
  assert.deepEqual(all.data.map(({ employeeNumber }) => employeeNumber), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([all.meta.total, all.meta.totalPages], [6, 1]);
  await inOrg(own, (tx) => tx.user.update({ where: { id: users.accounts.id }, data: { phone: "9876501234" } }));
  assert.deepEqual(await numbers("?search=LEAVER"), [6]);
  assert.deepEqual(await numbers("?search=5"), [5], "by ID");
  assert.deepEqual(await numbers(`?search=${encodeURIComponent("+91 98765 01234")}`), [5], "by mobile");
  assert.deepEqual(await numbers(`?search=${emailOf(users.manager.id)}`), [3], "by username");
  assert.deepEqual(await numbers("?type=role:COUNSELLOR"), [3, 4, 6]);
  assert.deepEqual(await numbers("?type=role:COUNSELLOR&page=2&limit=2"), [6]);
  assert.deepEqual(await numbers("?status=INACTIVE"), []);
  for (const bad of ["type=role:STUDENT", "type=x", "status=NOPE", "limit=101", `organizationId=${saas}`])
    assert.equal((await call("admin", "GET", `/manage?${bad}`)).status, 400, bad);
  const { text } = await call("admin", "GET", "/manage");
  for (const secret of ["passwordHash", "passwordCipher", "not-a-hash", users.student.id, users.saasStaff.id]) assert.equal(text.includes(secret), false, secret);
});

test("SAAS workspaces, other organizations, and people without organization-wide users:manage are refused", async () => {
  const target = users.saasStaff.id;
  for (const [method, path, body] of [
    ["GET", "/manage"], ["GET", "/manage/options"], ["GET", `/${target}/summary`], ["PATCH", `/${target}`, { name: "X" }],
    ["PUT", `/${target}/status`, { status: "INACTIVE" }], ["PUT", `/${target}/password`, { password: PASSWORD }],
    ["POST", `/${target}/password/reveal`], ["POST", `/${target}/login-details`], ["DELETE", `/${target}`], ["POST", "", newEmployee()],
  ] as const) {
    assert.equal((await call("saasAdmin", method, path, body)).status, 403, `SAAS ${method} ${path}`);
    assert.equal((await call("counsellor", method, path.replace(target, users.leaver.id), body)).status, 403, `counsellor ${method} ${path}`);
    assert.equal((await call("student", method, path, body)).status, 403, `student ${method} ${path}`);
    if (path.includes(target)) assert.equal((await call("admin", method, path, body)).status, 404, `other organization ${method} ${path}`);
  }
  assert.equal((await row(target, saas)).status, "ACTIVE");

  const setScope = (scope: string) => inOrg(own, (tx) => tx.roleGrant.create({ data: { id: randomUUID(), organizationId: own, role: "ACCOUNTS", permission: "users:manage", scope } }));
  const grant = await setScope("TEAM") as { id: string };
  assert.equal((await call("accounts", "GET", "/manage")).status, 403, "TEAM is not enough");
  await inOrg(own, (tx) => tx.roleGrant.delete({ where: { id: grant.id } }));
});

test("nobody can change themselves, an admin, or someone with more access", async () => {
  const flags = async (who: Who) => Object.fromEntries((await list("", who)).data.map((item) => [item.name, [item.canEdit, item.canControl]]));
  assert.deepEqual(await flags("admin"), { admin: [true, false], admin2: [true, false], manager: [true, true], counsellor: [true, true], accounts: [true, true], leaver: [true, true] });
  assert.deepEqual(await flags("manager"), { admin: [false, false], admin2: [false, false], manager: [false, false], counsellor: [true, true], accounts: [false, false], leaver: [true, true] });

  const changes = (id: string) => [
    ["PUT", `/${id}/status`, { status: "INACTIVE" }], ["PUT", `/${id}/password`, { password: PASSWORD }], ["DELETE", `/${id}`, undefined],
  ] as const;
  for (const target of ["admin", "admin2", "manager", "accounts"] as const)
    for (const [method, path, body] of [...changes(users[target].id), ["PATCH", `/${users[target].id}`, { name: "Changed" }] as const])
      assert.equal((await call("manager", method, path, body)).status, 403, `manager ${method} ${target}`);
  for (const target of ["admin", "admin2"] as const)
    for (const [method, path, body] of changes(users[target].id)) assert.equal((await call("admin", method, path, body)).status, 403, `admin ${method} ${target}`);
  assert.deepEqual((await list()).data.map(({ name, status }) => [name, status]).slice(0, 3), [["admin", "ACTIVE"], ["admin2", "ACTIVE"], ["manager", "ACTIVE"]]);
});

test("editing saves details and branches, and refuses branches that are closed or belong to someone else", async () => {
  const { id } = users.counsellor;
  const saved = await call("manager", "PATCH", `/${id}`, { name: " Asha ", phone: "+91 98765-43210", designation: "Senior", branchIds: [branches.north] });
  assert.equal(saved.status, 200, saved.text);
  const [asha] = (await list("?search=Asha")).data;
  assert.deepEqual([asha.name, asha.phone, asha.designation, asha.branches], ["Asha", "9876543210", "Senior", [{ id: branches.north, name: "Branch 1" }]]);
  for (const branchId of [branches.closed, branches.foreign, randomUUID()])
    assert.equal((await call("admin", "PATCH", `/${id}`, { branchIds: [branchId] })).status, 400);
  for (const bad of [{ name: " " }, { phone: "12345" }, { role: "CRM_ORGANIZATION_ADMIN" }, { email: "x@y.test" }, { employeeNumber: 9 }, {}])
    assert.equal((await call("admin", "PATCH", `/${id}`, bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual((await row(id)).branchLinks.length, 1, "a refused edit changes nothing");

  // A branch closed later stays until it is removed.
  await inOrg(own, (tx) => tx.branch.update({ where: { id: branches.north }, data: { isActive: false } }));
  assert.equal((await call("admin", "PATCH", `/${id}`, { designation: "", phone: null, branchIds: [branches.north] })).status, 200);
  assert.equal((await call("admin", "PATCH", `/${id}`, { branchIds: [] })).status, 200);
  const cleared = await row(id);
  assert.deepEqual([cleared.designation, cleared.phone, cleared.branchLinks.length], [null, null, 0]);
  await inOrg(own, (tx) => tx.branch.update({ where: { id: branches.north }, data: { isActive: true } }));
  assert.equal((await call("admin", "PATCH", `/${users.admin.id}`, { designation: "Owner" })).status, 200, "an admin may correct their own details");
});

test("a new password works, signs the employee out, and only the admin can view it", async () => {
  const { id } = users.counsellor;
  assert.equal((await list("?search=Asha")).data[0].passwordSaved, false);
  assert.equal("passwordSaved" in (await list("?search=Asha", "manager")).data[0], false);
  assert.equal((await call("admin", "POST", `/${id}/password/reveal`)).status, 409, "an older password cannot be viewed");
  assert.equal((await call("admin", "PUT", `/${id}/password`, { password: "weak" })).status, 400);

  const reset = await call("manager", "PUT", `/${id}/password`, { password: PASSWORD });
  assert.equal(reset.status, 200, reset.text);
  assert.equal(reset.text.includes(PASSWORD), false);
  const saved = await row(id);
  assert.ok(await bcrypt.compare(PASSWORD, saved.passwordHash));
  assert.equal(JSON.stringify(saved).includes(PASSWORD), false, "never stored as plain text");
  assert.equal((await call("counsellor", "GET", "")).status, 401, "signed out");

  assert.equal((await call("manager", "POST", `/${id}/password/reveal`)).status, 403);
  assert.equal((await audits("EMPLOYEE_PASSWORD_VIEWED", id)).length, 0);
  const viewed = await call("admin", "POST", `/${id}/password/reveal`);
  assert.deepEqual([viewed.status, viewed.json.data, viewed.headers.get("cache-control")], [200, { password: PASSWORD }, "no-store"]);
  const log = await audits("EMPLOYEE_PASSWORD_VIEWED", id);
  assert.deepEqual(log.map(({ actorUserId }) => actorUserId), [users.admin.id], "every view is logged");
  assert.equal(JSON.stringify([...log, ...(await audits("EMPLOYEE_PASSWORD_RESET", id))]).includes(PASSWORD), false);
  assert.equal((await list("?search=Asha")).data[0].passwordSaved, true);

  // A copy made for someone else, or with another key, cannot be read.
  await inOrg(own, (tx) => tx.employeePassword.update({ where: { userId: id }, data: { passwordCipher: encryptEmployeePassword(users.leaver.id, PASSWORD) } }));
  assert.equal((await list("?search=Asha")).data[0].passwordSaved, false);
  assert.equal((await call("admin", "POST", `/${id}/password/reveal`)).status, 409);
});

test("deactivating signs out and blocks sign-in; activating needs a password", async () => {
  const { id } = users.leaver;
  assert.equal((await call("leaver", "GET", "")).status, 403, "signed in, without users:manage");
  assert.equal((await call("admin", "PUT", `/${id}/status`, { status: "INACTIVE" })).status, 200);
  assert.equal((await call("leaver", "GET", "")).status, 401);
  assert.deepEqual(await numbers("?status=INACTIVE"), [6]);
  await assert.rejects(invite(own, emailOf(id), "ACCOUNTS"), /INVITATIONS_NOT_USED/, "an invitation cannot bring them back");
  await inOrg(own, (tx) => tx.user.update({ where: { id }, data: { passwordHash: null } }));
  assert.equal((await call("admin", "PUT", `/${id}/status`, { status: "ACTIVE" })).status, 409);
  assert.equal((await call("admin", "PUT", `/${id}/password`, { password: PASSWORD })).status, 200);
  assert.equal((await call("admin", "PUT", `/${id}/status`, { status: "ACTIVE" })).status, 200);
  await signIn("leaver");
  assert.equal((await call("leaver", "GET", "")).status, 403);
});

test("the dashboard is a read-only summary, and lead figures need access to every lead", async () => {
  const { id } = users.leaver;
  const day = 24 * 60 * 60 * 1000;
  await inOrg(own, async (tx) => {
    const lead = (lifecycleStatus: string) => tx.lead.create({ data: { id: randomUUID(), organizationId: own, ownerId: id, assignedToId: id, name: "Lead", lifecycleStatus } });
    const first = await lead("NEW");
    await lead("LOST");
    const followUp = (scheduledAt: Date, status = "PENDING") => ({ id: randomUUID(), organizationId: own, leadId: first.id, employeeId: id, createdById: id, type: "CALL", scheduledAt, status });
    await tx.leadFollowUp.createMany({ data: [followUp(new Date(Date.now() - 2 * day)), followUp(new Date(Date.now() + 3 * day)), followUp(new Date(), "COMPLETED")] });
  });
  const { json, text } = await call("admin", "GET", `/${id}/summary`);
  assert.deepEqual(json.data.leads, { total: 2, byStatus: { NEW: 1, LOST: 1 } });
  assert.deepEqual(json.data.followUps, { pending: 2, dueToday: 0, overdue: 1, completed: 1 });
  assert.equal(json.data.employee.employeeNumber, 6);
  assert.equal(/password/i.test(text), false);
  const limited = await call("manager", "GET", `/${id}/summary`);
  assert.deepEqual([limited.status, limited.json.data.leads, limited.json.data.followUps], [200, null, null]);
});

test("deleting hides the employee, keeps their history and never frees the ID or email", async () => {
  const { id } = users.leaver;
  await call("admin", "PATCH", `/${id}`, { branchIds: [branches.north] });
  assert.equal((await call("admin", "DELETE", `/${id}`)).status, 200);
  assert.deepEqual(await numbers(""), [1, 2, 3, 4, 5]);
  assert.equal((await call("leaver", "GET", "")).status, 401);
  const deleted = await row(id);
  assert.deepEqual([deleted.status, deleted.employeeNumber, deleted.employeePassword, deleted.branchLinks.length], ["DISABLED", 6, null, 0]);
  assert.ok(deleted.deletedAt);
  assert.equal(await inOrg(own, (tx) => tx.lead.count({ where: { assignedToId: id } })), 2, "leads stay assigned");
  assert.equal((await call("admin", "GET", "?limit=100")).json.data.some((item: { id: string }) => item.id === id), false, "also hidden in the basic list");
  for (const [method, path] of [["GET", "/permissions"], ["DELETE", ""], ["GET", "/summary"]] as const) assert.equal((await call("admin", method, `/${id}${path}`)).status, 404);
  assert.equal((await call("admin", "POST", "", newEmployee({ email: emailOf(id) }))).status, 409);
});

test("adding an employee creates an active account with an ID, branch, superior and only the chosen permissions", async () => {
  mails.length = 0;
  const forms = [newEmployee({ email: ` ${emailOf(randomUUID()).toUpperCase()} `, designation: "Senior", managerId: users.manager.id, permissions: ["users:manage"] }), newEmployee()];
  const added = await Promise.all(forms.map((form) => call("admin", "POST", "", form)));
  assert.deepEqual(added.map(({ status, json }) => [status, json.data.emailSent]), [[201, true], [201, true]], added[0]!.text);
  const [first, second] = await Promise.all(added.map(({ json }) => row(json.data.id)));
  assert.deepEqual([first.employeeNumber, second.employeeNumber].sort(), [370, 371], "two at once never share an ID");
  assert.deepEqual(
    [first.email, first.phone, first.designation, first.managerId, first.role, first.status, first.branchLinks.map((item: any) => item.branchId)],
    [forms[0]!.email.trim().toLowerCase(), "9876500000", "Senior", users.manager.id, "COUNSELLOR", "ACTIVE", [branches.north]],
  );
  assert.deepEqual(await overridesOf(first.id), [["leads:read", "DENY"], ["users:manage", "ALLOW"]]);
  assert.deepEqual(await overridesOf(second.id), [], "the department's own permissions are not stored again");

  // The welcome email has the login page, email and password. Nothing else holds the password.
  const mail = mails.find(({ to }) => to === first.email)!;
  for (const part of ["/login", first.email, PASSWORD]) assert.ok(mail.text.includes(part), part);
  assert.equal(mail.text.includes("accept-invite"), false);
  assert.equal(added.some(({ text }) => text.includes(PASSWORD)), false);
  const logs = await inOrg<any[]>(own, (tx) => tx.auditLog.findMany({ where: { recordId: first.id } }));
  assert.deepEqual(logs.map(({ action }) => action).sort(), ["EMPLOYEE_CREATED", "EMPLOYEE_LOGIN_EMAIL_SENT"]);
  assert.equal(JSON.stringify([logs, first]).includes(PASSWORD), false);
  assert.equal((await call("admin", "POST", `/${first.id}/password/reveal`)).json.data.password, PASSWORD);
  assert.equal((await auth.login(first.email, PASSWORD, {})).mfaRequired, false, "can sign in at once");

  // The superior can be changed later, but never to the employee or to someone outside.
  for (const managerId of [first.id, users.saasStaff.id, users.student.id, users.leaver.id])
    assert.equal((await call("admin", "PATCH", `/${first.id}`, { managerId })).status, 400);
  assert.equal((await call("admin", "PATCH", `/${first.id}`, { managerId: null })).status, 200);
});

test("an incomplete form, a used email and more access than the caller has are refused", async () => {
  const before = await inOrg<number>(own, (tx) => tx.user.count({ where: { organizationId: own } }));
  for (const bad of [
    { name: " " }, { email: "x" }, { phone: "" }, { phone: "123" }, { department: "" }, { department: "role:CRM_ORGANIZATION_ADMIN" }, { department: "role:STUDENT" },
    { department: `custom:${randomUUID()}` }, { branchIds: [] }, { branchIds: [branches.closed] }, { branchIds: [branches.foreign] }, { password: "weak" },
    { permissions: ["roles:manage"] }, { permissions: ["nothing:real"] }, { managerId: users.saasStaff.id }, { managerId: users.leaver.id }, { organizationId: saas }, { ownerId: users.admin.id },
  ]) assert.equal((await call("admin", "POST", "", newEmployee(bad))).status, 400, JSON.stringify(bad));
  assert.equal((await call("admin", "POST", "", newEmployee({ email: emailOf(users.counsellor.id) }))).status, 409);

  // The manager holds leads:read for their own leads only, and does not hold payments:verify.
  for (const form of [{ permissions: ["leads:read", "payments:verify"] }, { department: "role:ACCOUNTS", permissions: ["payments:verify"] }, { department: "role:ACCOUNTS", permissions: ["leads:read"] }])
    assert.equal((await call("manager", "POST", "", newEmployee(form))).status, 403, JSON.stringify(form));
  assert.equal(await inOrg(own, (tx) => tx.user.count({ where: { organizationId: own } })), before, "nothing was created");
  assert.equal((await call("manager", "POST", "", newEmployee())).status, 201);

  const { departments, permissions } = (await call("manager", "GET", "/manage/options")).json.data;
  assert.deepEqual(departments.find(({ value }: any) => value === "role:ACCOUNTS").scopes, { "payments:verify": "ALL" });
  const mayGive = Object.fromEntries(permissions.map(({ permission, scope }: any) => [permission, scope]));
  assert.deepEqual([mayGive["leads:read"], mayGive["users:manage"], mayGive["payments:verify"], mayGive["roles:manage"]], ["SELF", "ALL", "NONE", undefined]);
});

test("a failed email keeps the account, stays out of the log, and can be sent again", async () => {
  const lines: unknown[][] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { lines.push(args); };
  mailFails = true;
  let added, again;
  try {
    added = await call("admin", "POST", "", newEmployee({ name: "Nisha" }));
    again = await call("admin", "POST", `/${added.json.data.id}/login-details`);
  } finally {
    mailFails = false;
    console.error = originalError;
  }
  assert.deepEqual([added.status, added.json.data.emailSent, again.status], [201, false, 502]);
  assert.ok(lines.length);
  assert.equal(JSON.stringify([lines, added.text, again.text]).includes(PASSWORD), false);
  const { id } = added.json.data;
  assert.equal((await row(id)).status, "ACTIVE");
  assert.equal((await audits("EMPLOYEE_LOGIN_EMAIL_FAILED", id)).length, 2);

  mails.length = 0;
  assert.equal((await list("?search=Nisha", "manager")).data[0].canSendLogin, true);
  const sent = await call("manager", "POST", `/${id}/login-details`);
  assert.deepEqual([sent.status, sent.text.includes(PASSWORD), mails.length, mails[0]?.text.includes(PASSWORD)], [200, false, 1, true]);
  for (const target of ["admin", "admin2", "accounts", "manager"] as const)
    assert.equal((await call("manager", "POST", `/${users[target].id}/login-details`)).status, 403, target);
  assert.equal((await call("admin", "POST", `/${users.accounts.id}/login-details`)).status, 409, "no saved password");
  await call("admin", "PUT", `/${id}/status`, { status: "INACTIVE" });
  assert.equal((await call("admin", "POST", `/${id}/login-details`)).status, 409, "not active");
});

test("the Access popup shows and changes the permissions of an active custom role", async () => {
  const customRoleId = randomUUID();
  await inOrg(own, async (tx) => {
    await tx.customRole.create({ data: { id: customRoleId, organizationId: own, name: "Front Desk", code: "front_desk" } });
    await tx.customRoleGrant.createMany({ data: [["leads:read", "SELF"], ["branches:read", "ALL"]].map(([permission, scope]) => ({ id: randomUUID(), customRoleId, permission, scope })) });
  });
  const added = await call("admin", "POST", "", newEmployee({ department: `custom:${customRoleId}`, permissions: ["leads:read", "branches:read"] }));
  assert.equal(added.status, 201, added.text);
  const { id } = added.json.data;
  assert.deepEqual([(await row(id)).customRoleId, await overridesOf(id)], [customRoleId, []]);

  const given = async () => (await call("admin", "GET", `/${id}/permissions`)).json.data.permissions.filter((item: any) => item.effective).map(({ permission, scope }: any) => [permission, scope]);
  assert.deepEqual((await given()).sort(), [["branches:read", "ALL"], ["leads:read", "SELF"]]);
  assert.equal((await call("admin", "PUT", `/${id}/permissions`, { enabled: ["leads:read"] })).status, 200);
  assert.deepEqual(await overridesOf(id), [["branches:read", "DENY"]], "a kept permission is not widened");
  assert.deepEqual(await given(), [["leads:read", "SELF"]]);
});

test("employees cannot reset their own password by email; the Organization Admin can", async () => {
  const { id } = users.counsellor;
  const before = (await row(id)).passwordHash;
  const resetLinks = (userId: string) => inOrg<number>(own, (tx) => tx.authToken.count({ where: { userId, type: "PASSWORD_RESET" } }));
  mails.length = 0;
  await auth.requestPasswordReset(emailOf(id));
  assert.equal(await resetLinks(id), 0);
  assert.equal(mails.length, 1);
  assert.match(mails[0]!.text, /Organization Admin/);
  assert.equal(mails[0]!.text.includes("reset-password"), false);

  // A link sent before this rule no longer works.
  const old = await link(id, own, "PASSWORD_RESET");
  assert.equal(await auth.isEmailLinkUsable(old, "PASSWORD_RESET"), false);
  await assert.rejects(auth.resetPassword(old, "Another#Pass2"), /INVALID_LINK/);
  assert.equal((await row(id)).passwordHash, before);

  await auth.requestPasswordReset(emailOf(users.admin2.id));
  assert.equal(await resetLinks(users.admin2.id), 1);
  const adminLink = await link(users.admin2.id, own, "PASSWORD_RESET");
  assert.equal(await auth.isEmailLinkUsable(adminLink, "PASSWORD_RESET"), true);
  await auth.resetPassword(adminLink, "Another#Pass2");
  const admin = await row(users.admin2.id);
  assert.ok(await bcrypt.compare("Another#Pass2", admin.passwordHash));
  assert.equal(admin.employeePassword, null, "an admin's password is never saved");
});

test("a YouTuber login is not an employee and keeps its own password", async () => {
  const id = randomUUID();
  await inOrg(own, (tx) => tx.user.create({ data: { id, organizationId: own, email: emailOf(id), name: "Creator", role: "YOUTUBER", status: "INVITED" } }));
  await auth.acceptInvite(await link(id, own, "INVITATION"), PASSWORD, {});
  const accepted = await row(id);
  assert.deepEqual([accepted.status, accepted.employeeNumber, accepted.employeePassword], ["ACTIVE", null, null]);
  assert.equal((await call("admin", "PUT", `/${id}/password`, { password: PASSWORD })).status, 404);
  await auth.requestPasswordReset(emailOf(id));
  assert.equal(await inOrg(own, (tx) => tx.authToken.count({ where: { userId: id, type: "PASSWORD_RESET" } })), 1, "Forgot Password sends a link");
  await auth.resetPassword(await link(id, own, "PASSWORD_RESET"), "Another#Pass2");
  assert.ok(await bcrypt.compare("Another#Pass2", (await row(id)).passwordHash));
});

test("earlier invitations still work, a reset activates the employee instead, and SAAS invitations are unchanged", async () => {
  await assert.rejects(invite(own, emailOf(randomUUID()), "COUNSELLOR"), /INVITATIONS_NOT_USED/);
  const [accepts, waits] = [randomUUID(), randomUUID()];
  await inOrg(own, (tx) => tx.user.createMany({ data: [accepts, waits].map((id) => ({ id, organizationId: own, email: emailOf(id), name: "Invited", role: "COUNSELLOR", status: "INVITED" })) }));
  await auth.acceptInvite(await link(accepts, own, "INVITATION"), PASSWORD, {});
  assert.equal((await call("admin", "POST", `/${accepts}/password/reveal`)).json.data.password, PASSWORD);

  const unused = await link(waits, own, "INVITATION");
  assert.equal((await call("admin", "PUT", `/${waits}/status`, { status: "ACTIVE" })).status, 409);
  assert.equal((await call("admin", "PUT", `/${waits}/password`, { password: PASSWORD })).status, 200);
  assert.equal((await row(waits)).status, "ACTIVE");
  await assert.rejects(auth.acceptInvite(unused, "Another#Pass2", {}), /INVALID_LINK/, "the invitation is cancelled");

  lookupOrganization = saas;
  const outside = await invite(saas, emailOf(randomUUID()), "SALES_MANAGER");
  await auth.acceptInvite(await link(outside.userId, saas, "INVITATION"), PASSWORD, {});
  const saasRow = await row(outside.userId, saas);
  assert.deepEqual([saasRow.status, saasRow.employeeNumber, saasRow.employeePassword], ["ACTIVE", null, null]);
  await auth.resetPassword(await link(outside.userId, saas, "PASSWORD_RESET"), "Another#Pass2");
  assert.ok(await bcrypt.compare("Another#Pass2", (await row(outside.userId, saas)).passwordHash), "SAAS employees still use Forgot Password");
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(
  databaseUrl?.includes("/crm_permissions_test"),
  "API test DATABASE_URL must target crm_permissions_test",
);
const [{ accessToken }, { prisma }, { crmLeadRouter }, { errorHandler }] =
  await Promise.all([
    import("../../lib/tokens.js"),
    import("../../lib/prisma.js"),
    import("./crm-routes.js"),
    import("../../lib/errors.js"),
  ]);
const client = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const internal = randomUUID();
const internalB = randomUUID();
const saas = randomUUID();
const users = {
  admin: {
    id: randomUUID(),
    organizationId: internal,
    role: "CRM_ORGANIZATION_ADMIN",
  },
  /** Sees only leads assigned to them. May not export. */
  counsellor: {
    id: randomUUID(),
    organizationId: internal,
    role: "COUNSELLOR",
  },
  /** May read every lead, but export only their own. */
  manager: {
    id: randomUUID(),
    organizationId: internal,
    role: "SALES_MANAGER",
  },
  /** May read every lead, but not open reports. */
  noReports: {
    id: randomUUID(),
    organizationId: internal,
    role: "SALES_REPRESENTATIVE",
  },
  foreign: {
    id: randomUUID(),
    organizationId: internalB,
    role: "CRM_ORGANIZATION_ADMIN",
  },
  saasAdmin: {
    id: randomUUID(),
    organizationId: saas,
    role: "CRM_ORGANIZATION_ADMIN",
  },
} as const;
type Who = keyof typeof users;
const tokens = new Map<Who, string>();
const [countryId, stateId, otherStateId, branchId, sourceId] = Array.from(
  { length: 5 },
  () => randomUUID(),
) as [string, string, string, string, string];

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) =>
  client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
      return run(tx);
    },
    { timeout: 20_000 },
  );

// The database allows a single INTERNAL workspace, so two SAAS test workspaces are presented as INTERNAL.
const presentedUsers = new Set<string>(
  Object.values(users)
    .filter((user) => user.organizationId !== saas)
    .map(({ id }) => id),
);
const originalTransaction = (prisma as any).$transaction;
(prisma as any).$transaction = (run: any, options: any) =>
  typeof run !== "function"
    ? originalTransaction.call(prisma, run, options)
    : originalTransaction.call(
        prisma,
        (tx: any) =>
          run(
            new Proxy(tx, {
              get: (object, key) =>
                key !== "refreshToken"
                  ? object[key]
                  : new Proxy(object.refreshToken, {
                      get: (model, method) =>
                        method !== "findFirst"
                          ? model[method]
                          : async (args: any) => {
                              const row = await model.findFirst(args);
                              if (
                                row?.user?.organization?.workspaceType &&
                                presentedUsers.has(args.where.userId)
                              )
                                row.user.organization.workspaceType =
                                  "INTERNAL";
                              return row;
                            },
                    }),
            }),
          ),
        options,
      );

const app = express();
app.use(cookieParser());
app.use("/leads", crmLeadRouter);
app.use(errorHandler);
const server = app.listen(0);

const get = (who: Who, path: string) => {
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return fetch(`http://127.0.0.1:${address.port}/leads/report${path}`, {
    headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}` },
  });
};
const report = async (who: Who, query: Record<string, string> = {}) => {
  const response = await get(who, `?${new URLSearchParams(query)}`);
  const json = (await response.json()) as any;
  assert.equal(response.status, 200, JSON.stringify(json));
  return json.data as {
    items: any[];
    total: number;
    summary: Record<string, number>;
  };
};
const names = async (query: Record<string, string>, who: Who = "admin") =>
  (await report(who, { sortBy: "name", sortOrder: "asc", ...query })).items
    .map(({ name }) => name)
    .join(",");
const csvNames = async (who: Who, query = "") => {
  const response = await get(
    who,
    `/export?format=csv&sortBy=name&sortOrder=asc${query}`,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return (await response.text())
    .trim()
    .split("\r\n")
    .slice(1)
    .map((line) => line.split('","')[5])
    .join(",");
};

type LeadInput = {
  id: string;
  name: string;
  status: string;
  at: string;
  assignedToId?: string;
  phone?: string;
  father?: string;
  source?: string;
  sourceId?: string;
  branch?: boolean;
  state?: string;
  deleted?: boolean;
};
const leadIds = Object.fromEntries(
  ["A", "B", "C", "D", "E", "F", "X"].map((name) => [name, randomUUID()]),
) as Record<string, string>;
// Written as plain SQL, so the test does not depend on lead columns the report never uses.
const addLead = (organizationId: string, ownerId: string, l: LeadInput) =>
  inOrg(
    organizationId,
    (tx) => tx.$executeRaw`
  INSERT INTO "Lead" ("id", "organizationId", "ownerId", "name", "phone", "normalizedPhone", "parentName", "lifecycleStatus", "source", "sourceId", "assignedEmployeeId", "branchId", "stateId", "countryId", "createdAt", "updatedAt", "deletedAt")
  VALUES (${l.id}, ${organizationId}, ${ownerId}, ${l.name}, ${l.phone ?? null}, ${l.phone ?? null}, ${l.father ?? null}, ${l.status}::"LeadLifecycleStatus", ${l.source ?? null}::"LeadSourceKind", ${l.sourceId ?? null},
    ${l.assignedToId ?? null}, ${l.branch ? branchId : null}, ${l.branch ? stateId : (l.state ?? null)}, ${l.branch || l.state ? countryId : null}, ${new Date(l.at)}, now(), ${l.deleted ? new Date() : null})`,
  );

before(async () => {
  await inOrg(internal, async (tx) => {
    await tx.country.create({
      data: {
        id: countryId,
        name: `Test ${countryId}`,
        isoCode: countryId.slice(0, 8),
      },
    });
    await tx.state.create({
      data: { id: stateId, countryId, name: "Report A", stateCode: "R1" },
    });
    await tx.state.create({
      data: { id: otherStateId, countryId, name: "Report B", stateCode: "R2" },
    });
  });
  for (const organizationId of [internal, internalB, saas])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({
        data: {
          id: organizationId,
          name: organizationId,
          slug: `report-${organizationId}`,
          workspaceType: "SAAS",
        },
      });
      for (const [name, user] of Object.entries(users)) {
        if (user.organizationId !== organizationId) continue;
        const familyId = randomUUID();
        await tx.user.create({
          data: {
            id: user.id,
            organizationId,
            email: `${user.id}@test.invalid`,
            name,
            role: user.role,
            status: "ACTIVE",
            mustChangePassword: false,
          },
        });
        await tx.refreshToken.create({
          data: {
            id: randomUUID(),
            userId: user.id,
            familyId,
            tokenHash: randomUUID(),
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        });
        tokens.set(
          name as Who,
          accessToken({
            userId: user.id,
            organizationId,
            role: user.role as never,
            sessionId: familyId,
          }),
        );
      }
      const grant = (role: string, scopes: Record<string, string>) =>
        Object.entries(scopes).map(([permission, scope]) => ({
          id: randomUUID(),
          organizationId,
          role,
          permission,
          scope,
        }));
      await tx.roleGrant.createMany({
        data: [
          ...grant("CRM_ORGANIZATION_ADMIN", {
            "leads:read": "ALL",
            "reports:read": "ALL",
            "leads:export": "ALL",
          }),
          ...grant("COUNSELLOR", {
            "leads:read": "ALL",
            "reports:read": "ALL",
          }),
          ...grant("SALES_MANAGER", {
            "leads:read": "ALL",
            "reports:read": "ALL",
            "leads:export": "SELF",
          }),
          ...grant("SALES_REPRESENTATIVE", {
            "leads:read": "ALL",
            "leads:export": "ALL",
          }),
        ],
      });
    });
  await inOrg(internal, async (tx) => {
    await tx.leadSource.create({
      data: {
        id: sourceId,
        organizationId: internal,
        code: "FAIR",
        name: "Education Fair",
      },
    });
    await tx.branch.create({
      data: {
        id: branchId,
        organizationId: internal,
        stateId,
        branchName: "Main",
        branchCode: "RPT",
        branchNumber: 1,
      },
    });
  });
  const owner = users.admin.id;
  for (const lead of [
    // 20:00 UTC on 1 December is already 2 December in India.
    {
      name: "A",
      status: "NEW",
      at: "2026-12-01T20:00:00Z",
      assignedToId: users.counsellor.id,
      phone: "919800000011",
      father: "Zed",
      sourceId,
      branch: true,
    },
    {
      name: "B",
      status: "CONTACTED",
      at: "2026-12-02T10:00:00Z",
      source: "WEBSITE",
      state: otherStateId,
    },
    {
      name: "C",
      status: "FOLLOW_UP",
      at: "2026-12-03T10:00:00Z",
      assignedToId: users.counsellor.id,
      father: "=1+1",
      branch: true,
    },
    {
      name: "D",
      status: "LOST",
      at: "2026-12-04T10:00:00Z",
      source: "WEBSITE",
    },
    {
      name: "E",
      status: "CONVERTED",
      at: "2026-12-05T10:00:00Z",
      source: "MANUAL",
    },
    {
      name: "F",
      status: "QUALIFIED",
      at: "2026-12-06T10:00:00Z",
      assignedToId: users.manager.id,
      source: "OTHER",
      branch: true,
    },
  ] satisfies Array<Omit<LeadInput, "id">>)
    await addLead(internal, owner, { ...lead, id: leadIds[lead.name]! });
  await addLead(internal, owner, {
    id: leadIds.X!,
    name: "X deleted",
    status: "NEW",
    at: "2026-12-02T10:00:00Z",
    deleted: true,
  });
  await addLead(internalB, users.foreign.id, {
    id: randomUUID(),
    name: "Foreign",
    status: "NEW",
    at: "2026-12-02T10:00:00Z",
    assignedToId: users.foreign.id,
  });
  // C is registered, although its own status is still Follow up. The registration of F was cancelled.
  await inOrg(internal, (tx) =>
    tx.student.createMany({
      data: [
        ["C", null],
        ["F", new Date()],
      ].map(([name, cancelledAt]) => ({
        id: randomUUID(),
        organizationId: internal,
        leadId: leadIds[name as string],
        branchId,
        stateId,
        fullName: name,
        phone: "919800000012",
        registrationNo: randomUUID(),
        registrationId: randomUUID(),
        cancelledAt,
        ...(cancelledAt ? { cancelledById: owner, cancelReason: "Test" } : {}),
      })),
    }),
  );
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  (prisma as any).$transaction = originalTransaction;
  for (const organizationId of [internal, internalB, saas])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      await tx.refreshToken.deleteMany({ where: { user: where } });
      for (const model of [
        "student",
        "lead",
        "branch",
        "leadSource",
        "roleGrant",
        "user",
      ])
        await tx[model].deleteMany({ where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  // Another test running at the same time may have picked one of these states. Wait until it has cleaned up.
  for (let attempt = 1; ; attempt += 1)
    try {
      await inOrg(internal, async (tx) => {
        await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.deleteMany({ where: { id: countryId } });
      });
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40)
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  await Promise.all([client.$disconnect(), prisma.$disconnect()]);
});

test("each lead is in exactly one card and the cards follow the filters", async () => {
  const all = await report("admin");
  assert.equal(
    all.total,
    6,
    "deleted leads and other organizations are left out",
  );
  assert.deepEqual(all.summary, {
    total: 6,
    followUp: 2,
    untouched: 1,
    registered: 2,
    cancelled: 1,
  });
  assert.equal(all.items[0].name, "F", "newest first");
  for (const [statuses, expected] of [
    ["FOLLOW_UP", "B,F"],
    ["UNTOUCHED", "A"],
    ["REGISTERED", "C,E"],
    ["CANCELLED", "D"],
    ["UNTOUCHED,CANCELLED", "A,D"],
  ] as const)
    assert.equal(await names({ statuses }), expected, statuses);
  assert.deepEqual(
    (await report("admin", { statuses: "REGISTERED" })).summary,
    { total: 2, followUp: 0, untouched: 0, registered: 2, cancelled: 0 },
  );
  assert.deepEqual(
    (await report("admin", { sources: "kind:WEBSITE" })).summary,
    { total: 2, followUp: 1, untouched: 0, registered: 0, cancelled: 1 },
  );
});

test("filters, search and whole days in India", async () => {
  assert.equal(await names({ sources: `id:${sourceId}` }), "A");
  assert.equal(await names({ sources: `id:${sourceId},kind:MANUAL` }), "A,E");
  assert.equal(await names({ sources: "kind:NOPE" }), "");
  assert.equal(await names({ branchIds: branchId }), "A,C,F");
  assert.equal(await names({ stateIds: otherStateId }), "B");
  assert.equal(await names({ counsellorIds: users.counsellor.id }), "A,C");
  assert.equal(
    await names({ counsellorIds: `NONE,${users.manager.id}` }),
    "B,D,E,F",
  );
  assert.equal(await names({ from: "2026-12-02", to: "2026-12-02" }), "A,B");
  assert.equal(await names({ to: "2026-12-01" }), "");
  assert.equal(await names({ search: "9800000011" }), "A");
  assert.equal(await names({ search: "zed" }), "A");
  assert.equal(
    await names({ search: leadIds.D!.slice(-8).toUpperCase() }),
    "D",
  );
  for (const bad of [
    "from=2026-02-30",
    "from=2026-12-05&to=2026-12-01",
    "statuses=NOPE",
    "sortBy=passwordHash",
    "limit=101",
    "organizationId=x",
  ])
    assert.equal((await get("admin", `?${bad}`)).status, 400, bad);
});

test("sorting works on every column and pages do not repeat leads", async () => {
  for (const sortBy of [
    "counsellor",
    "source",
    "branch",
    "name",
    "fatherName",
    "phone",
    "country",
    "state",
    "createdAt",
    "status",
  ])
    for (const sortOrder of ["asc", "desc"]) {
      const seen: string[] = [];
      for (const page of ["1", "2", "3"])
        seen.push(
          ...(
            await report("admin", { sortBy, sortOrder, page, limit: "2" })
          ).items.map(({ name }) => name),
        );
      assert.equal(
        [...seen].sort().join(","),
        "A,B,C,D,E,F",
        `${sortBy} ${sortOrder}`,
      );
    }
  assert.equal(
    (await report("admin", { sortBy: "name", sortOrder: "desc" })).items
      .map(({ name }) => name)
      .join(","),
    "F,E,D,C,B,A",
  );
});

test("counsellors see only their own leads, and the filter names follow the same limit", async () => {
  assert.equal(await names({}, "counsellor"), "A,C");
  assert.equal(
    await names({ counsellorIds: users.manager.id }, "counsellor"),
    "",
  );
  const options = async (who: Who) =>
    ((await (await get(who, "/options")).json()) as any).data;
  const own = await options("counsellor");
  assert.deepEqual(
    own.counsellors.map(({ id }: any) => id),
    [users.counsellor.id],
  );
  assert.deepEqual(
    own.states.map(({ name }: any) => name),
    ["Report A"],
  );
  const all = await options("admin");
  assert.deepEqual(
    all.sources.map(({ name }: any) => name),
    ["Education Fair", "Manual", "Other", "Website"],
  );
  assert.equal(all.counsellors.length, 2);
});

test("exports hold every matching lead, one page, or only what the user may export", async () => {
  assert.equal(await csvNames("admin"), "A,B,C,D,E,F");
  assert.equal(await csvNames("admin", "&statuses=FOLLOW_UP"), "B,F");
  assert.equal(await csvNames("admin", "&page=2&limit=4"), "E,F");
  assert.equal(
    await csvNames("manager"),
    "F",
    "reads every lead, exports only their own",
  );
  const csv = await (await get("admin", "/export?format=csv&search=C")).text();
  assert.ok(
    csv.includes(`"'=1+1"`),
    "a value that looks like a formula is made safe",
  );
  const excel = await get("admin", "/export?format=xlsx");
  assert.equal(excel.status, 200);
  assert.equal(
    Buffer.from(await excel.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    "PK",
  );
});

test("wrong role, workspace or organization is refused", async () => {
  for (const path of ["", "/options", "/export?format=csv"]) {
    assert.equal(
      (await get("noReports", path)).status,
      403,
      `no reports:read ${path}`,
    );
    assert.equal((await get("saasAdmin", path)).status, 403, `SAAS ${path}`);
  }
  assert.equal(
    (await get("counsellor", "/export?format=csv")).status,
    403,
    "no leads:export",
  );
  assert.equal(await names({}, "foreign"), "Foreign");
  assert.equal(await names({ branchIds: branchId }, "foreign"), "");
});

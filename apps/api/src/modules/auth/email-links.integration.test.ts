import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ tokenHash }, { prisma }, { authRouter }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("./routes.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const organizationId = randomUUID();
const invited = randomUUID(), active = randomUUID();
const inOrg = <T>(run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });
// The test database user may not call the lookup that finds an account's organization before sign-in.
const originalQueryRaw = (prisma as any).$queryRaw;
(prisma as any).$queryRaw = async () => [{ organizationId }];
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/api/auth", authRouter);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api/auth`;

const addToken = async (userId: string, type: "INVITATION" | "PASSWORD_RESET", expiresInMs = 600_000) => {
  const raw = randomBytes(48).toString("base64url");
  await inOrg((tx) => tx.authToken.create({ data: { userId, type, tokenHash: tokenHash(raw), expiresAt: new Date(Date.now() + expiresInMs) } }));
  return raw;
};
const open = async (page: string, token: string) => {
  const response = await fetch(`${base}/${page}/open?token=${encodeURIComponent(token)}`, { redirect: "manual" });
  return { status: response.status, location: new URL(response.headers.get("location")!), cookie: response.headers.get("set-cookie") ?? "", body: await response.text(), headers: response.headers };
};
const submit = (page: string, cookie: string, password: string) => fetch(`${base}/${page}`, {
  method: "POST",
  headers: { "content-type": "application/json", cookie: cookie.split(";")[0]! },
  body: JSON.stringify({ password, confirmPassword: password }),
});

after(async () => {
  (prisma as any).$queryRaw = originalQueryRaw;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await inOrg(async (tx) => {
    const where = { organizationId };
    await tx.authToken.deleteMany({ where: { user: where } });
    await tx.auditLog.deleteMany({ where });
    await tx.refreshToken.deleteMany({ where: { user: where } });
    await tx.user.deleteMany({ where });
    await tx.organization.deleteMany({ where: { id: organizationId } });
  });
  await client.$disconnect();
  await prisma.$disconnect();
});

test("emailed links open a clean address and stay single use", async (t) => {
  await inOrg(async (tx) => {
    await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `links-${organizationId}`, workspaceType: "SAAS" } });
    await tx.user.createMany({ data: [
      { id: invited, organizationId, email: `${invited}@test.invalid`, name: "Invited", role: "SALES_MANAGER", status: "INVITED" },
      { id: active, organizationId, email: `${active}@test.invalid`, name: "Active", role: "SALES_MANAGER", status: "ACTIVE" },
    ] });
  });

  for (const [page, userId, type] of [["accept-invite", invited, "INVITATION"], ["reset-password", active, "PASSWORD_RESET"]] as const)
    await t.test(page, async () => {
      const token = await addToken(userId, type);
      const opened = await open(page, token);
      assert.equal(opened.status, 303);
      assert.equal(opened.location.pathname, `/${page}`);
      assert.equal(opened.location.search, "", "the address the person sees has no token");
      assert.equal(opened.body.includes(token), false);
      assert.equal(opened.headers.get("cache-control"), "no-store");
      assert.equal(opened.headers.get("referrer-policy"), "no-referrer");
      assert.match(opened.cookie, /HttpOnly/i);
      assert.match(opened.cookie, /Path=\/api\/auth/i);
      assert.match(opened.cookie, /Max-Age=1800/i);
      assert.equal((await open(page, token)).location.search, "", "opening the link again does not use it up");

      const saved = await submit(page, opened.cookie, "Clean#Link1");
      assert.equal(saved.status, 200, await saved.clone().text());
      assert.equal((await saved.text()).includes(token), false);
      assert.match(saved.headers.get("set-cookie") ?? "", /_link=;/, "the link cookie is cleared");
      assert.equal((await submit(page, opened.cookie, "Second#Try1")).status, 400, "a used link cannot be used again");
      assert.equal((await open(page, token)).location.search, "?link=invalid");
    });

  await t.test("expired, wrong and missing links are refused without a usable cookie", async () => {
    const reset = await addToken(active, "PASSWORD_RESET");
    for (const [page, token] of [
      ["reset-password", await addToken(active, "PASSWORD_RESET", -1000)],
      ["accept-invite", reset],
      ["reset-password", "short"],
      ["reset-password", "x".repeat(64)],
      ["reset-password", ""],
    ] as const) {
      const opened = await open(page, token);
      assert.equal(opened.status, 303);
      assert.equal(opened.location.search, "?link=invalid", page);
      if (token) assert.equal(opened.cookie.includes(token), false);
    }
    assert.equal((await submit("reset-password", "", "Clean#Link1")).status, 400);
  });

  await t.test("a failure while checking the link does not repeat it in the reply", async () => {
    const token = await addToken(active, "PASSWORD_RESET");
    const lookup = (prisma as any).$queryRaw;
    (prisma as any).$queryRaw = async () => { throw new Error("database unavailable"); };
    try {
      const opened = await open("reset-password", token);
      assert.equal(opened.status, 303);
      assert.equal(opened.location.search, "?link=unavailable");
      assert.equal(opened.body.includes(token), false);
    } finally {
      (prisma as any).$queryRaw = lookup;
    }
  });
});

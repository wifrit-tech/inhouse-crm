import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import pg from "pg";

/** The database itself must refuse a repeated UTR, whatever the API does. */
const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const pool = new pg.Pool({ connectionString: databaseUrl, max: 6 });
const orgA = randomUUID(), orgB = randomUUID();
const orgs = [orgA, orgB].map((id) => ({ id, user: randomUUID(), ledger: randomUUID(), branch: randomUUID(), students: [randomUUID(), randomUUID()] }));
const countryId = randomUUID(), stateId = randomUUID();
type Org = (typeof orgs)[number];

const inOrg = async <T>(organizationId: string, run: (client: pg.PoolClient) => Promise<T>) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.organization_id', $1, true)", [organizationId]);
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

let receipt = 0;
const insertPayment = async (client: pg.PoolClient, org: Org, studentId: string, utr: string) => {
  const id = randomUUID();
  receipt += 1;
  await client.query(
    `INSERT INTO "ConsultancyEntry" ("id","organizationId","studentId","type","entryDate","particulars","amount","receiptNumber","mode","ledgerId","utr","requestId","createdById")
     VALUES ($1::text,$2,$3,'PAYMENT',CURRENT_DATE,'Consultancy Fee',100,$4,'UPI',$5,$6,$1::text,$7)`,
    [id, org.id, studentId, receipt, org.ledger, utr, org.user],
  );
  return id;
};
const duplicateUtr = (error: { code?: string; constraint?: string }) =>
  error.code === "23505" && error.constraint === "ConsultancyEntry_active_utr_unique";

before(async () => {
  await pool.query(`INSERT INTO "Country" ("id","name","isoCode","updatedAt") VALUES ($1,$2,$3,now())`, [countryId, `Test ${countryId}`, countryId.slice(0, 8)]);
  await pool.query(`INSERT INTO "State" ("id","countryId","name","stateCode","updatedAt") VALUES ($1,$2,$3,'UT',now())`, [stateId, countryId, `Test ${stateId}`]);
  for (const org of orgs)
    await inOrg(org.id, async (client) => {
      await client.query(`INSERT INTO "Organization" ("id","name","slug","workspaceType","updatedAt") VALUES ($1::text,$1::text,$2,'SAAS',now())`, [org.id, `utr-${org.id}`]);
      await client.query(`INSERT INTO "User" ("id","organizationId","email","name","role","status","updatedAt") VALUES ($1,$2,$3,'Accounts','ACCOUNTS','ACTIVE',now())`, [org.user, org.id, `${org.user}@test.invalid`]);
      await client.query(`INSERT INTO "Branch" ("id","organizationId","stateId","branchName","branchCode","branchNumber","updatedAt") VALUES ($1,$2,$3,'Test',$4,1,now())`, [org.branch, org.id, stateId, `B-${org.branch.slice(0, 6)}`]);
      await client.query(`INSERT INTO "ConsultancyLedger" ("id","organizationId","name","updatedAt") VALUES ($1,$2,'Bank',now())`, [org.ledger, org.id]);
      for (const student of org.students) {
        await client.query(
          `INSERT INTO "Student" ("id","organizationId","branchId","stateId","fullName","phone","registrationNo","registrationId","updatedAt") VALUES ($1::text,$2,$3,$4,'Student','9000000000',$1::text,$1::text,now())`,
          [student, org.id, org.branch, stateId],
        );
        await client.query(`INSERT INTO "ConsultancyAccount" ("studentId","organizationId","totalFee","updatedAt") VALUES ($1,$2,1000,now())`, [student, org.id]);
      }
    });
});

after(async () => {
  for (const { id } of orgs)
    await inOrg(id, async (client) => {
      await client.query(`DELETE FROM "ConsultancyEntry" WHERE "organizationId" = $1 AND "reversesEntryId" IS NOT NULL`, [id]);
      for (const table of ["ConsultancyEntry", "ConsultancyAccount", "ConsultancyLedger", "Student", "Branch", "User"])
        await client.query(`DELETE FROM "${table}" WHERE "organizationId" = $1`, [id]);
      await client.query(`DELETE FROM "Organization" WHERE "id" = $1`, [id]);
    });
  // Another test running at the same time may have picked this state. Wait until it has cleaned up.
  for (let attempt = 1; ; attempt += 1)
    try {
      await pool.query(`DELETE FROM "State" WHERE "id" = $1`, [stateId]);
      await pool.query(`DELETE FROM "Country" WHERE "id" = $1`, [countryId]);
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== "23503" || attempt === 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  await pool.end();
});

test("two students' payments with the same UTR, sent at the same moment, are not both saved", async () => {
  const [org] = orgs as [Org, Org];
  const [one, two] = org.students as [string, string];
  let bothInserting!: () => void;
  const ready = new Promise<void>((resolve) => (bothInserting = resolve));
  let started = 0;
  const pay = (studentId: string, utr: string) =>
    inOrg(org.id, async (client) => {
      // Both transactions are open before either one saves.
      if (++started === 2) bothInserting();
      await ready;
      const id = await insertPayment(client, org, studentId, utr);
      await client.query("SELECT pg_sleep(0.2)");
      return id;
    });
  const results = await Promise.allSettled([pay(one, "UTR-Race-1"), pay(two, " utr-race-1 ")]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  const refused = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
  assert.ok(duplicateUtr(refused.reason), String(refused.reason));
  const saved = await inOrg(org.id, (client) => client.query(`SELECT count(*)::int AS "count" FROM "ConsultancyEntry" WHERE lower(btrim("utr")) = 'utr-race-1'`));
  assert.equal(saved.rows[0].count, 1);
});

test("the UTR of a reversed payment can be used again, once", async () => {
  const [org] = orgs as [Org, Org];
  const [one, two] = org.students as [string, string];
  const wrong = await inOrg(org.id, (client) => insertPayment(client, org, one, "UTR-Reverse-1"));
  await assert.rejects(inOrg(org.id, (client) => insertPayment(client, org, two, "UTR-Reverse-1")), duplicateUtr);
  const reverse = () =>
    inOrg(org.id, async (client) => {
      const id = randomUUID();
      await client.query(
        `INSERT INTO "ConsultancyEntry" ("id","organizationId","studentId","type","entryDate","particulars","amount","narration","reversesEntryId","requestId","createdById")
         VALUES ($1::text,$2,$3,'REVERSAL',CURRENT_DATE,'Reversal',100,'Wrong student',$4,$1::text,$5)`,
        [id, org.id, one, wrong, org.user],
      );
      await client.query(`UPDATE "ConsultancyEntry" SET "reversedAt" = now() WHERE "id" = $1`, [wrong]);
    });
  await reverse();
  await inOrg(org.id, (client) => insertPayment(client, org, two, "UTR-Reverse-1"));
  await assert.rejects(inOrg(org.id, (client) => insertPayment(client, org, one, "UTR-Reverse-1")), duplicateUtr);
  await assert.rejects(reverse(), (error: { code?: string }) => error.code === "23505", "an entry can be reversed only once");
});

test("UTRs are separate for each organization, and other organizations' entries stay hidden", async () => {
  const [mine, other] = orgs as [Org, Org];
  await inOrg(mine.id, (client) => insertPayment(client, mine, mine.students[0]!, "UTR-Shared-1"));
  await inOrg(other.id, (client) => insertPayment(client, other, other.students[0]!, "UTR-Shared-1"));
  const visible = await inOrg(other.id, (client) => client.query(`SELECT DISTINCT "organizationId" FROM "ConsultancyEntry"`));
  assert.deepEqual(visible.rows, [{ organizationId: other.id }]);
  await assert.rejects(inOrg(other.id, (client) => insertPayment(client, mine, mine.students[0]!, "UTR-Foreign-1")), "row-level security refuses another organization's row");
});

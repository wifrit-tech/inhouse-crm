const url = process.env.DATABASE_URL;
if (!url || new URL(url).pathname.slice(1).split("/")[0] !== "crm_permissions_test") throw new Error("Refusing to seed outside crm_permissions_test.");
const adminUrl = new URL(url);
if (!["localhost", "127.0.0.1", "::1"].includes(adminUrl.hostname)) throw new Error("Refusing to seed a non-local database.");
const database = await import("pg");
const client = new database.Client({ connectionString: url });
await client.connect();
try {
  const [{ database_name }] = (await client.query("SELECT current_database() AS database_name")).rows;
  if (database_name !== "crm_permissions_test") throw new Error(`Refusing to seed connected database ${database_name}.`);
} finally { await client.end(); }
const { listActiveOrganizationIds, prisma, tenantTransaction } = await import("../../lib/prisma.js");
const { seedAdmissionLookups } = await import("./lookup-seed.js");
try {
  const ids = await listActiveOrganizationIds();
  let inserted = 0;
  for (const id of ids) inserted += (await tenantTransaction(id, (tx) => seedAdmissionLookups(tx, id))).count;
  console.log(`Checked ${ids.length} organizations in crm_permissions_test; inserted ${inserted} missing lookup values.`);
} finally { await prisma.$disconnect(); }

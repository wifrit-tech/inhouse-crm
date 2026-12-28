import { seedLeadManagerRole } from "./lead-manager-role.js";

const localDatabaseUrl = process.env.LOCAL_DATABASE_URL;
if (!localDatabaseUrl)
  throw new Error(
    "LOCAL_DATABASE_URL is required; other database URLs are not used for this seed.",
  );
const localDatabase = new URL(localDatabaseUrl);
if (
  !new Set(["localhost", "127.0.0.1", "::1"]).has(localDatabase.hostname) ||
  localDatabase.pathname.slice(1) !== "crm_dev"
)
  throw new Error(
    "Refusing to seed the Lead Manager role outside the local crm_dev database.",
  );
process.env.DATABASE_URL = localDatabaseUrl;

const { listActiveOrganizationIds, prisma, tenantTransaction } =
  await import("../prisma.js");

try {
  const organizationIds = await listActiveOrganizationIds();
  let inserted = 0;
  for (const id of organizationIds)
    if (await tenantTransaction(id, (tx) => seedLeadManagerRole(tx, id)))
      inserted += 1;
  console.log(
    `Checked ${organizationIds.length} organizations in local crm_dev; added ${inserted} Lead Manager roles.`,
  );
} finally {
  await prisma.$disconnect();
}

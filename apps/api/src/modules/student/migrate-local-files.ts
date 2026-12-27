import "../../lib/load-env.js";
import { listActiveOrganizationIds, prisma } from "../../lib/prisma.js";
import { assertCloudinaryConfigured } from "./cloudinary-storage.js";
import { migrateLocalFiles } from "./local-file-migration.js";

// Moves files saved on this machine to Cloudinary. A dry run unless --apply is given.
const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
const apply = process.argv.includes("--apply");
const organizationId = option("organization");
const source = process.env.NODE_ENV === "production" ? "NEON_DATABASE_URL" : "LOCAL_DATABASE_URL";
console.log(`Using the database set in ${process.env[source] ? source : "DATABASE_URL"}. ${apply ? "Records will be updated." : "Dry run: nothing is uploaded or changed."}`);
try {
  if (apply && (!organizationId || option("confirm-organization") !== organizationId))
    throw new Error("Apply requires --organization=<id> and --confirm-organization=<same id>.");
  if (apply) assertCloudinaryConfigured();
  for (const id of organizationId ? [organizationId] : await listActiveOrganizationIds()) {
    const report = await migrateLocalFiles(id, apply);
    console.log(JSON.stringify(report, null, 2));
    if (apply && report.problems.length) process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}

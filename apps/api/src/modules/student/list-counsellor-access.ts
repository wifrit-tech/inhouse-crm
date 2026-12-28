import "../../lib/load-env.js";
import {
  listActiveOrganizationIds,
  prisma,
  tenantTransaction,
} from "../../lib/prisma.js";
import { listCounsellorsMissingStudentAccess } from "./counsellor-access.js";

// Read-only report: which counsellors would lose the Students page.
const source =
  process.env.NODE_ENV === "production"
    ? "NEON_DATABASE_URL"
    : "LOCAL_DATABASE_URL";
console.log(
  `Reading the database set in ${process.env[source] ? source : "DATABASE_URL"}. Nothing is changed.`,
);
try {
  for (const organizationId of await listActiveOrganizationIds()) {
    const organization = await tenantTransaction(organizationId, async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return tx.organization.findFirst({
        where: { id: organizationId },
        select: { name: true, workspaceType: true },
      });
    });
    // Counsellors and student records exist only in Internal CRM.
    if (organization?.workspaceType !== "INTERNAL") continue;
    const { checked, missingAccess } =
      await listCounsellorsMissingStudentAccess(organizationId);
    console.log(
      `\n${organization.name}: ${missingAccess.length} of ${checked} active counsellors need a grant.`,
    );
    if (missingAccess.length)
      console.table(
        missingAccess.map(({ name, email, missing }) => ({
          name,
          email,
          missing: missing.join(", "),
        })),
      );
  }
} finally {
  await prisma.$disconnect();
}

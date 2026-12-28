import "../../lib/load-env.js";
import { prisma, tenantTransaction } from "../../lib/prisma.js";
import { assignApplicationSlugs } from "./application-slug.js";

const organizationId = process.argv
  .find((arg) => arg.startsWith("--organization="))
  ?.slice("--organization=".length);
const apply = process.argv.includes("--apply");
const confirmation = process.argv
  .find((arg) => arg.startsWith("--confirm-organization="))
  ?.slice("--confirm-organization=".length);

if (!organizationId) throw new Error("Pass --organization=<organization-id>.");
if (apply && confirmation !== organizationId)
  throw new Error(
    "Apply requires --confirm-organization=<same-organization-id>.",
  );

try {
  await tenantTransaction(organizationId, async (tx) => {
    const students = await tx.student.findMany({
      where: {
        organizationId,
        cancelledAt: null,
        payments: {
          some: { organizationId, stage: "REGISTRATION", status: "VERIFIED" },
        },
      },
      select: {
        id: true,
        applications: {
          where: { organizationId, withdrawnAt: null },
          select: { id: true, collegeId: true, preference: true },
        },
        agentCollegeIdSnapshot: true,
      },
    });
    const verified = students.length;
    const knownApplications = students.reduce(
      (count, student) => count + student.applications.length,
      0,
    );
    const missing = students.flatMap((student) =>
      !student.applications.length && student.agentCollegeIdSnapshot
        ? [
            {
              studentId: student.id,
              collegeId: student.agentCollegeIdSnapshot,
              preference: 1,
            },
          ]
        : [],
    );
    const agentPreferenceCandidates = missing.length;
    const withoutPreferenceSource = students.filter(
      (student) =>
        !student.applications.length && !student.agentCollegeIdSnapshot,
    ).length;
    console.log(
      JSON.stringify(
        {
          mode: apply ? "apply" : "dry-run",
          organizationId,
          verifiedStudents: verified,
          existingApplications: knownApplications,
          missingApplicationsToCreate: agentPreferenceCandidates,
          studentsWithoutSavedPreferenceSource: withoutPreferenceSource,
        },
        null,
        2,
      ),
    );
    if (!apply) return;
    let created = 0;
    for (const application of missing) {
      const result = await tx.collegeApplication.createMany({
        data: [{ organizationId, ...application }],
        skipDuplicates: true,
      });
      created += result.count;
      await assignApplicationSlugs(tx, organizationId, application.studentId);
    }
    console.log(JSON.stringify({ created }, null, 2));
  });
} finally {
  await prisma.$disconnect();
}

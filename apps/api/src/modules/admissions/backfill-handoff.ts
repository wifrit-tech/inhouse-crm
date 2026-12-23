import "../../lib/load-env.js";
import { prisma, tenantTransaction } from "../../lib/prisma.js";
import { handoffVerifiedStudent } from "./payment-handoff.js";

const organizationId = process.argv.find((arg) => arg.startsWith("--organization="))?.slice("--organization=".length);
const apply = process.argv.includes("--apply");
const confirmation = process.argv.find((arg) => arg.startsWith("--confirm-organization="))?.slice("--confirm-organization=".length);

if (!organizationId) throw new Error("Pass --organization=<organization-id>.");
if (apply && confirmation !== organizationId)
  throw new Error("Apply requires --confirm-organization=<same-organization-id>.");

try {
  await tenantTransaction(organizationId, async (tx) => {
    const students = await tx.student.findMany({
      where: {
        organizationId,
        cancelledAt: null,
        payments: { some: { organizationId, stage: "REGISTRATION", status: "VERIFIED" } },
      },
      select: {
        id: true,
        applications: { where: { organizationId, withdrawnAt: null }, select: { id: true, assignedToId: true } },
        agentCollegeIdSnapshot: true,
      },
    });
    const verified = students.length;
    const knownApplications = students.reduce((count, student) => count + student.applications.length, 0);
    const unassigned = students.reduce((count, student) => count + student.applications.filter((application) => !application.assignedToId).length, 0);
    const agentPreferenceCandidates = students.filter((student) => !student.applications.length && student.agentCollegeIdSnapshot).length;
    const withoutPreferenceSource = students.filter((student) => !student.applications.length && !student.agentCollegeIdSnapshot).length;
    console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", organizationId, verifiedStudents: verified, existingApplications: knownApplications, unassignedApplications: unassigned, possibleAgentSnapshotApplications: agentPreferenceCandidates, studentsWithoutSavedPreferenceSource: withoutPreferenceSource }, null, 2));
    if (!apply) return;
    const manager = await tx.user.findFirst({ where: { organizationId, status: "ACTIVE", role: "CRM_ORGANIZATION_ADMIN" }, orderBy: { id: "asc" }, select: { id: true } });
    if (!manager) throw new Error("An active organization administrator is required to audit the backfill.");
    let created = 0;
    let assigned = 0;
    for (const student of students) {
      const result = await handoffVerifiedStudent(tx, { organizationId, studentId: student.id, actorUserId: manager.id });
      created += result.created;
      assigned += result.assigned;
    }
    console.log(JSON.stringify({ created, assigned }, null, 2));
  });
} finally {
  await prisma.$disconnect();
}

import type { Prisma } from "../../generated/prisma/client.js";
import { assignApplicationSlugs } from "./application-slug.js";

type Tx = Prisma.TransactionClient;

/** Tells every eligible officer once. Choosing colleges again after paying must not repeat it. */
const notifyEligibleOfficers = async (tx: Tx, organizationId: string, studentId: string, applicationId: string, officerIds: string[]) => {
  const type = "admission.application_available";
  const sent = await tx.notification.findFirst({
    where: { organizationId, type, payload: { path: ["applicationId"], equals: applicationId } },
    select: { id: true },
  });
  if (sent) return;
  await tx.notification.createMany({
    data: officerIds.map((userId) => ({
      organizationId,
      userId,
      type,
      payload: { applicationId, studentId, message: "A verified student application is ready. You can work on it until an officer is assigned." },
    })),
  });
};

/**
 * Hands a paid student's applications to Admission. Existing college preferences are reused, and the Agent
 * snapshot preference is created only when its application is absent. A college with one officer assigns that
 * officer. With several, the application stays unassigned and all of them can see it.
 */
export const handoffVerifiedStudent = async (tx: Tx, input: {
  organizationId: string;
  studentId: string;
  /** Null when Razorpay, not a person, confirmed the payment. */
  actorUserId: string | null;
}) => {
  const student = await tx.student.findFirst({
    where: { id: input.studentId, organizationId: input.organizationId, cancelledAt: null },
    select: {
      id: true,
      agentCollegeIdSnapshot: true,
      applications: {
        where: { organizationId: input.organizationId, withdrawnAt: null },
        orderBy: { preference: "asc" },
        select: { id: true, collegeId: true, preference: true, assignedToId: true },
      },
    },
  });
  if (!student) return { created: 0, assigned: 0, shared: 0, unassigned: 0 };

  let created = 0;
  let applications = student.applications;
  if (!applications.length && student.agentCollegeIdSnapshot) {
    const college = await tx.college.findFirst({
      where: { id: student.agentCollegeIdSnapshot, organizationId: input.organizationId, isActive: true },
      select: { id: true },
    });
    if (college) {
      const result = await tx.collegeApplication.createMany({
        data: [{ organizationId: input.organizationId, studentId: student.id, collegeId: college.id, preference: 1 }],
        skipDuplicates: true,
      });
      created = result.count;
      await assignApplicationSlugs(tx, input.organizationId, student.id);
      applications = await tx.collegeApplication.findMany({
        where: { organizationId: input.organizationId, studentId: student.id, withdrawnAt: null },
        orderBy: { preference: "asc" },
        select: { id: true, collegeId: true, preference: true, assignedToId: true },
      });
    }
  }

  let assigned = 0;
  let shared = 0;
  let unassigned = 0;
  for (const application of applications) {
    if (application.assignedToId) continue;
    const employees = await tx.employeeCollegeAccess.findMany({
      where: {
        organizationId: input.organizationId,
        collegeId: application.collegeId,
        employee: { organizationId: input.organizationId, status: "ACTIVE", role: "ADMISSION" },
      },
      orderBy: { employeeId: "asc" },
      select: { employeeId: true },
    });
    if (!employees.length) {
      unassigned += 1;
      continue;
    }
    if (employees.length > 1) {
      await notifyEligibleOfficers(tx, input.organizationId, student.id, application.id, employees.map(({ employeeId }) => employeeId));
      shared += 1;
      continue;
    }
    const chosen = employees[0]!.employeeId;
    const changed = await tx.collegeApplication.updateMany({
      where: { id: application.id, organizationId: input.organizationId, assignedToId: null, withdrawnAt: null },
      data: { assignedToId: chosen },
    });
    if (!changed.count) continue;
    await tx.collegeApplicationAssignmentHistory.create({
      data: { organizationId: input.organizationId, applicationId: application.id, previousAssigneeId: null, newAssigneeId: chosen, changedById: input.actorUserId },
    });
    await tx.auditLog.create({
      data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: "admission.application_assigned", recordType: "CollegeApplication", recordId: application.id, metadata: { from: null, to: chosen, source: "payment_handoff" } },
    });
    await tx.notification.create({
      data: { organizationId: input.organizationId, userId: chosen, type: "admission.application_assigned", payload: { applicationId: application.id, studentId: student.id, message: "A verified student application was assigned to you." } },
    });
    assigned += 1;
  }
  return { created, assigned, shared, unassigned };
};

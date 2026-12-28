import type { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/** Reuses saved college preferences and only creates the Agent snapshot preference when its application is absent. */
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
  if (!student) return { created: 0, assigned: 0, unassigned: 0 };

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
      applications = await tx.collegeApplication.findMany({
        where: { organizationId: input.organizationId, studentId: student.id, withdrawnAt: null },
        orderBy: { preference: "asc" },
        select: { id: true, collegeId: true, preference: true, assignedToId: true },
      });
    }
  }

  let assigned = 0;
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
    const loads = await Promise.all(employees.map(async ({ employeeId }) => ({
      employeeId,
      open: await tx.collegeApplication.count({
        where: {
          organizationId: input.organizationId,
          withdrawnAt: null,
          assignedToId: employeeId,
          OR: [
            { statusId: null },
            { status: { code: { notIn: ["REJECTED", "ADMISSION_LETTER_RECEIVED", "WITHDRAWN"] } } },
          ],
        },
      }),
    })));
    loads.sort((a, b) => a.open - b.open || a.employeeId.localeCompare(b.employeeId));
    const chosen = loads[0]?.employeeId;
    if (!chosen) {
      unassigned += 1;
      continue;
    }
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
  return { created, assigned, unassigned };
};

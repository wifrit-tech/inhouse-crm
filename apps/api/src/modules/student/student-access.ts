/** The caller must already limit a LEAD_MANAGER to the students they can see. */
export const canStaffViewStudentDocument = (
  actor: { organizationId: string; userId: string; role: string; studentId: string },
  student: { id: string; organizationId: string; assignedCounsellorId: string | null },
) => student.id === actor.studentId && student.organizationId === actor.organizationId &&
  (actor.role === "CRM_ORGANIZATION_ADMIN" || actor.role === "LEAD_MANAGER" ||
    (actor.role === "COUNSELLOR" && student.assignedCounsellorId === actor.userId));

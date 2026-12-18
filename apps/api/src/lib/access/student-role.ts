import { prisma, tenantTransaction } from "../prisma.js";

/**
 * Student login accounts are not staff. Correct any legacy accounts that
 * were created with a staff role, without deleting or re-creating them.
 */
export const backfillStudentRoles = async () => {
  const organizations = await prisma.organization.findMany({
    select: { id: true },
  });
  for (const organization of organizations) {
    try {
      await tenantTransaction(organization.id, async (tx) => {
        const students = await tx.student.findMany({
          where: { userId: { not: null } },
          select: { userId: true },
        });
        const userIds = [
          ...new Set(students.flatMap(({ userId }) => (userId ? [userId] : []))),
        ];
        if (userIds.length === 0) return;
        await tx.user.updateMany({
          where: { id: { in: userIds }, role: { not: "STUDENT" } },
          data: { role: "STUDENT", customRoleId: null },
        });
      });
    } catch {
      // Best effort: a tenant that cannot be corrected is still blocked from
      // staff APIs by the student profile check in withTenant.
    }
  }
};

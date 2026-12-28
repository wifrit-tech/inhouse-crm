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
        const affected = await tx.user.findMany({
          where: { id: { in: userIds }, OR: [{ role: { not: "STUDENT" } }, { customRoleId: { not: null } }] },
          select: { id: true, role: true, customRoleId: true, permissionMode: true, customPermissions: { select: { permissionId: true } } },
        });
        for (const user of affected) {
          await tx.userPermission.deleteMany({ where: { organizationId: organization.id, userId: user.id } });
          await tx.user.update({ where: { id: user.id }, data: { role: "STUDENT", customRoleId: null, permissionMode: "INHERIT" } });
          await tx.auditLog.create({ data: { organizationId: organization.id, action: "USER_DEPARTMENT_CHANGED", recordType: "User", recordId: user.id, metadata: { oldValue: { role: user.role, customRoleId: user.customRoleId, permissionMode: user.permissionMode, permissions: user.customPermissions.map(({ permissionId }) => permissionId) }, newValue: { role: "STUDENT", customRoleId: null, permissionMode: "INHERIT", permissions: [] }, reason: "student_role_backfill" } } });
        }
      });
    } catch {
      // Best effort: a tenant that cannot be corrected is still blocked from
      // staff APIs by the student profile check in withTenant.
    }
  }
};

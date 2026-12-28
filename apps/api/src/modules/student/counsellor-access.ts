import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { tenantTransaction } from "../../lib/prisma.js";

export const STUDENT_PERMISSIONS = ["students:read", "students:write"] as const;

/**
 * Lists active counsellors whose effective permissions lack students:read or
 * students:write. PostgreSQL rejects any write inside these transactions.
 */
export const listCounsellorsMissingStudentAccess = async (
  organizationId: string,
) => {
  const counsellors = await tenantTransaction(organizationId, async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return tx.user.findMany({
      where: { organizationId, role: "COUNSELLOR", status: "ACTIVE" },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, email: true },
    });
  });
  const missingAccess = [];
  for (const counsellor of counsellors) {
    const missing = await tenantTransaction(organizationId, async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const denied: string[] = [];
      for (const permission of STUDENT_PERMISSIONS)
        if (
          (await getUserEffectivePermissionScope(
            tx,
            organizationId,
            counsellor.id,
            permission,
          )) === "NONE"
        )
          denied.push(permission);
      return denied;
    });
    if (missing.length) missingAccess.push({ ...counsellor, missing });
  }
  return { checked: counsellors.length, missingAccess };
};

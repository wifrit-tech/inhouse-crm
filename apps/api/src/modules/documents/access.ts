import type { Request } from "express";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { account } from "../admissions/route-support.js";

/** Opens the module: every list, report and student page, and View and Download. */
export const DOCUMENT_VIEW = "documents:read";
export type DocumentAction = "documents:manage" | "documents:export";

/** Whose documents this person may reach. */
export interface DocumentUser {
  organizationId: string;
  userId: string;
  /** Only students whose lead is assigned to them. */
  ownOnly: boolean;
  /** Only students of these branches. Null means every branch. */
  branchIds: string[] | null;
}

const forbidden = () =>
  new ApiError(403, "FORBIDDEN", "You do not have permission to do this. Ask your Organization Admin if you need it.");

/**
 * Use after `withTenant(DOCUMENT_VIEW)`. The permission decides who gets in, whatever the role. The role only decides
 * whose students they see: the Admin everyone, a counsellor their own, and everybody else those of their branches.
 * A permission limited to the person's own records (SELF) never opens more than their own students.
 */
export const documentUser = async (req: Request, ...actions: DocumentAction[]): Promise<DocumentUser> => {
  const { organizationId, userId, role, isAdmin } = await account(req);
  if (isAdmin) return { organizationId, userId, ownOnly: false, branchIds: null };
  const scopes = [
    req.recordScope ?? "NONE",
    ...(await Promise.all(
      actions.map((permission) =>
        getUserEffectivePermissionScope(tenantPrisma as unknown as PrismaClient, organizationId, userId, permission),
      ),
    )),
  ];
  if (scopes.includes("NONE")) throw forbidden();
  if (role === "COUNSELLOR" || scopes.includes("SELF")) return { organizationId, userId, ownOnly: true, branchIds: null };
  const branches = await tenantPrisma.user.findFirst({
    where: { id: userId, organizationId },
    select: { managedBranches: { select: { id: true } }, branchLinks: { select: { branchId: true } } },
  });
  return {
    organizationId,
    userId,
    ownOnly: false,
    branchIds: [
      ...new Set([
        ...(branches?.managedBranches ?? []).map(({ id }) => id),
        ...(branches?.branchLinks ?? []).map(({ branchId }) => branchId),
      ]),
    ],
  };
};

/** `documentStudentWhere` in filters.ts is the same rule in SQL, so change both together. */
export const reachableStudents = (user: DocumentUser): Prisma.StudentWhereInput => ({
  organizationId: user.organizationId,
  cancelledAt: null,
  ...(user.ownOnly ? { lead: { assignedToId: user.userId } } : {}),
  ...(user.branchIds ? { branchId: { in: user.branchIds } } : {}),
});

/**
 * Admission letters uploaded by staff are not documents to verify, and Admission staff may not see every one of them.
 * They stay on their own screens. A letter that the student uploaded is a normal document.
 */
export const VISIBLE_DOCUMENTS: Prisma.StudentDocumentWhereInput = {
  OR: [{ docTypeId: null }, { docType: { code: { not: "ADMISSION_LETTER" } } }, { uploadedBy: { role: "STUDENT" } }],
};

export const studentNotFound = () =>
  new ApiError(404, "NOT_FOUND", "This student was not found. Refresh the list and try again.");

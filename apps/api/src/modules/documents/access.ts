import type { Request } from "express";
import { RESTRICTED_DOCUMENT_TYPES, type DocumentVerification, type VerificationLevel } from "@crm/shared";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { account } from "../admissions/route-support.js";

/** Opens the student lists, the reports and every student page. */
export const DOCUMENT_VIEW = "documents:read";
/** Each opens the list of its level, with Preview, Approve and Reject. Neither needs another permission. */
export const VERIFY: Record<VerificationLevel, string> = { 1: "documents:verify-1", 2: "documents:verify-2" };
/** Any of these opens a student page, but a verifier of level 2 sees only documents that passed level 1. */
export const DOCUMENT_ANY = [DOCUMENT_VIEW, VERIFY[1], VERIFY[2]];
export const HIV_VIEW = "documents:view-hiv";

/** Whose documents this person may reach. */
export interface DocumentUser {
  organizationId: string;
  userId: string;
  /** Only students whose lead is assigned to them. */
  ownOnly: boolean;
  /** Only students of these branches. Null means every branch. */
  branchIds: string[] | null;
}
/** Somebody who opened the Documents module, and what they may do there. */
export interface DocumentStaff extends DocumentUser {
  /** Without it, HIV Reports are left out everywhere, also from counts. */
  canViewHiv: boolean;
  /** Levels this person may decide. */
  levels: VerificationLevel[];
  /** They opened the module only as a verifier of level 2. */
  secondOnly: boolean;
}

const forbidden = () =>
  new ApiError(403, "FORBIDDEN", "You do not have permission to do this. Ask your Organization Admin if you need it.");

const scopeOf = (organizationId: string, userId: string, permission: string) =>
  getUserEffectivePermissionScope(tenantPrisma as unknown as PrismaClient, organizationId, userId, permission);

/** For the screens of other modules that also show documents. The Organization Admin always may. */
export const canViewHivReports = async (organizationId: string, userId: string, isAdmin: boolean) =>
  isAdmin || (await scopeOf(organizationId, userId, HIV_VIEW)) !== "NONE";

/**
 * The permission decides who gets in, whatever the role. The role only decides whose students they see: the Admin
 * everyone, a counsellor their own, and everybody else those of their branches. A permission limited to the person's own
 * records (SELF) never opens more than their own students.
 */
const reach = async (organizationId: string, userId: string, ownOnly: boolean): Promise<DocumentUser> => {
  if (ownOnly) return { organizationId, userId, ownOnly, branchIds: null };
  const branches = await tenantPrisma.user.findFirst({
    where: { id: userId, organizationId },
    select: { managedBranches: { select: { id: true } }, branchLinks: { select: { branchId: true } } },
  });
  return {
    organizationId,
    userId,
    ownOnly,
    branchIds: [
      ...new Set([
        ...(branches?.managedBranches ?? []).map(({ id }) => id),
        ...(branches?.branchLinks ?? []).map(({ branchId }) => branchId),
      ]),
    ],
  };
};

/** Use after `withTenant(<permission>)`. The Admission Cell has the same reach. */
export const documentUser = async (req: Request): Promise<DocumentUser> => {
  const { organizationId, userId, role, isAdmin } = await account(req);
  if (isAdmin) return { organizationId, userId, ownOnly: false, branchIds: null };
  const scope = req.recordScope ?? "NONE";
  if (scope === "NONE") throw forbidden();
  return reach(organizationId, userId, role === "COUNSELLOR" || scope === "SELF");
};

/** Use after `withTenant` with the same `anyOf`. One of them is enough, and every permission in `also` is needed on top. */
export const documentStaff = async (req: Request, anyOf: readonly string[], also: readonly string[] = []): Promise<DocumentStaff> => {
  const { organizationId, userId, role, isAdmin } = await account(req);
  if (isAdmin) return { organizationId, userId, ownOnly: false, branchIds: null, canViewHiv: true, levels: [1, 2], secondOnly: false };
  const asked = [...new Set([...DOCUMENT_ANY, HIV_VIEW, ...anyOf, ...also])];
  const scopes = new Map(await Promise.all(asked.map(async (permission) => [permission, await scopeOf(organizationId, userId, permission)] as const)));
  const holds = (permission: string) => scopes.get(permission) !== "NONE";
  const isOwn = (permission: string) => scopes.get(permission) === "SELF";
  const opened = anyOf.filter(holds);
  if (!opened.length || !also.every(holds)) throw forbidden();
  return {
    ...(await reach(organizationId, userId, role === "COUNSELLOR" || opened.every(isOwn) || also.some(isOwn))),
    canViewHiv: holds(HIV_VIEW),
    levels: ([1, 2] as const).filter((level) => holds(VERIFY[level])),
    secondOnly: opened.every((permission) => permission === VERIFY[2]),
  };
};

/** `documentStudentWhere` in filters.ts is the same rule in SQL, and `notifyVerifiers` in notify.ts the reverse, so change them together. */
export const reachableStudents = (user: DocumentUser): Prisma.StudentWhereInput => ({
  organizationId: user.organizationId,
  cancelledAt: null,
  ...(user.ownOnly ? { lead: { assignedToId: user.userId } } : {}),
  ...(user.branchIds ? { branchId: { in: user.branchIds } } : {}),
});

/** Add it to every query of documents for staff, with the person's `canViewHiv`. */
export const exceptRestricted = (canViewHiv: boolean): Prisma.StudentDocumentWhereInput =>
  canViewHiv ? {} : { OR: [{ docTypeId: null }, { docType: { code: { notIn: [...RESTRICTED_DOCUMENT_TYPES] } } }] };

const AFTER_FIRST: DocumentVerification[] = ["PENDING_V2", "REJECTED_V2", "VERIFIED"];
/** Documents of the module. Admission letters uploaded by staff have no verification and stay on their own screens. */
export const visibleDocuments = (user: DocumentStaff): Prisma.StudentDocumentWhereInput => ({
  verification: user.secondOnly ? { in: AFTER_FIRST } : { not: null },
  ...exceptRestricted(user.canViewHiv),
});

export const studentNotFound = () =>
  new ApiError(404, "NOT_FOUND", "This student was not found. Refresh the list and try again.");
export const documentNotFound = () =>
  new ApiError(404, "NOT_FOUND", "This document was not found. Refresh the page and try again.");

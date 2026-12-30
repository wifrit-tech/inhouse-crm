import type { Request } from "express";
import type { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { account } from "../admissions/route-support.js";

export type ConsultancyPermission = (typeof CONSULTANCY_PERMISSIONS)[number];

const forbidden = () =>
  new ApiError(403, "FORBIDDEN", "You do not have permission to do this. Ask your Organization Admin if you need it.");

/**
 * Use after `withTenant(<page permission>)`. Every action permission is needed on top of the page.
 * Counsellors see only students whose lead is assigned to them, and so does anyone whose permission does not
 * cover the whole organization. Admission staff are refused even when someone ticked these permissions for them.
 */
export const consultancyUser = async (req: Request, ...actions: ConsultancyPermission[]) => {
  const a = await account(req);
  if (a.isAdmin) return { ...a, ownOnly: false };
  if (a.role === "ADMISSION") throw forbidden();
  const scopes = [
    req.recordScope ?? "NONE",
    ...(await Promise.all(
      actions.map((permission) =>
        getUserEffectivePermissionScope(tenantPrisma as unknown as PrismaClient, a.organizationId, a.userId, permission),
      ),
    )),
  ];
  if (scopes.includes("NONE")) throw forbidden();
  return { ...a, ownOnly: a.role === "COUNSELLOR" || scopes.some((scope) => scope !== "ALL") };
};

/** The two pages that open a statement. Name the page with the action, because either page passes `withTenant`. */
export const STATEMENT_ACCESS: ConsultancyPermission[][] = [
  ["consultancy:receivables", "consultancy:statement"],
  ["consultancy:cancelled", "consultancy:statement"],
];

/**
 * For what several screens share, such as the statement and the photo. One complete choice is enough, and the widest
 * access counts. A choice with the Cancelled Students page reaches only cancelled students, so put it last.
 */
export const consultancyUserWithAny = async (req: Request, ...choices: ConsultancyPermission[][]) => {
  const checks = await Promise.allSettled(
    choices.map(async (permissions) => ({
      ...(await consultancyUser(req, ...permissions)),
      cancelledOnly: permissions.includes("consultancy:cancelled"),
    })),
  );
  const allowed = checks.flatMap((check) => (check.status === "fulfilled" ? [check.value] : []));
  const user = allowed.find(({ ownOnly, cancelledOnly }) => !ownOnly && !cancelledOnly) ?? allowed[0];
  if (!user) throw (checks[0] as PromiseRejectedResult).reason;
  return user;
};

export type ConsultancyUser = Pick<Awaited<ReturnType<typeof consultancyUser>>, "organizationId" | "userId" | "ownOnly"> & {
  /** Opened from Cancelled Students without access to Fees Receivable. */
  cancelledOnly?: boolean;
};

/** A student this person may not see is reported as missing. */
export const findConsultancyStudent = async (tx: Prisma.TransactionClient, user: ConsultancyUser, studentId: string) => {
  const student = await tx.student.findFirst({
    where: {
      id: studentId,
      organizationId: user.organizationId,
      ...(user.ownOnly ? { lead: { assignedToId: user.userId } } : {}),
      ...(user.cancelledOnly ? { cancelledAt: { not: null } } : {}),
    },
    select: { id: true, cancelledAt: true, registrationCompletedAt: true },
  });
  if (!student) throw new ApiError(404, "NOT_FOUND", "This student was not found. Refresh the list and try again.");
  return student;
};

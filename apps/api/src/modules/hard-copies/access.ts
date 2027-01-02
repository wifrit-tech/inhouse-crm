import type { Request } from "express";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { account } from "../admissions/route-support.js";
import { leadReach, type LeadReach } from "../leads/visibility.js";

export const HARD_COPY_VIEW = "hard-copies:read";
export const HARD_COPY_MANAGE = "hard-copies:manage";
export const HARD_COPY_EXPORT = "hard-copies:export";

/** Somebody who works with the papers, on the Hard Copy page or in Document Handover. */
export interface HardCopyUser {
  organizationId: string;
  userId: string;
  /** For the shared student lists. Here `reaches` limits the students. */
  ownOnly: false;
  /** One for each permission that was needed. A student must be within all of them. */
  reaches: LeadReach[];
}

/**
 * Everybody, the Organization Admin too, needs the permission to read leads and all of `permissions`. The students are those whose leads this person sees in the CRM, narrowed
 * by the scope of each permission, so these permissions alone never shows more students than the CRM does.
 */
export const paperUser = async (
  req: Request,
  permissions: readonly string[],
): Promise<HardCopyUser> => {
  const { organizationId, userId } = await account(req);
  const scopes = new Set(
    await Promise.all(
      ["leads:read", ...permissions].map(
        (permission) =>
          getUserEffectivePermissionScope(
            tenantPrisma as unknown as PrismaClient,
            organizationId,
            userId,
            permission,
          ),
      ),
    ),
  );
  if (scopes.has("NONE"))
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You do not have permission to do this. Ask your Organization Admin if you need it.",
    );
  const reaches = await tenantTransaction(organizationId, async (tx) => {
    const found: LeadReach[] = [];
    // `account` has already refused workspaces that are not INTERNAL.
    for (const scope of scopes)
      found.push(
        await leadReach(tx, {
          organizationId,
          userId,
          workspaceType: "INTERNAL",
          scope,
        }),
      );
    return found;
  });
  return { organizationId, userId, ownOnly: false, reaches };
};

/** Use after `withTenant(<permission of the route>)`, in every route of the Hard Copy page. */
export const hardCopyUser = (
  req: Request,
  action?: typeof HARD_COPY_MANAGE | typeof HARD_COPY_EXPORT,
) => paperUser(req, [HARD_COPY_VIEW, ...(action ? [action] : [])]);

const isOneOf = (column: Prisma.Sql, values: readonly string[]) =>
  values.length
    ? Prisma.sql`${column} IN (${Prisma.join([...values])})`
    : Prisma.sql`false`;

/**
 * The students within every reach. The aliases are those of STUDENT_FROM: `s` the student and `l` their lead. A student
 * without a lead came from an agent: whoever sees all leads sees them, and a branch manager those of their branches.
 */
export const withinReach = ({ reaches }: HardCopyUser): Prisma.Sql[] =>
  reaches.flatMap((reach) => {
    switch (reach.kind) {
      case "ALL":
        return [];
      case "BRANCHES":
        return [
          isOneOf(
            Prisma.sql`(CASE WHEN l."id" IS NULL THEN s."branchId" ELSE l."branchId" END)`,
            reach.branchIds,
          ),
        ];
      case "ASSIGNED":
        return [Prisma.sql`l."assignedEmployeeId" = ${reach.userId}`];
      case "PEOPLE":
        return [
          Prisma.sql`(${isOneOf(Prisma.sql`l."ownerId"`, reach.userIds)} OR ${isOneOf(Prisma.sql`l."assignedEmployeeId"`, reach.userIds)})`,
        ];
    }
  });

export const studentNotFound = () =>
  new ApiError(
    404,
    "NOT_FOUND",
    "This student was not found. Refresh the list and try again.",
  );

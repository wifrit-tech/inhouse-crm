import type { Prisma } from "../../generated/prisma/client.js";
import { LeadApiError } from "./http.js";
import type { RequestActor } from "./service.js";

/** Which leads somebody reaches in the CRM. */
export type LeadReach =
  | { kind: "ALL" }
  /** Leads of these branches. */
  | { kind: "BRANCHES"; branchIds: string[] }
  /** Leads assigned to this person. */
  | { kind: "ASSIGNED"; userId: string }
  /** Leads that one of these people owns or is assigned to. */
  | { kind: "PEOPLE"; userIds: string[] };

export const forbidden = () =>
  new LeadApiError(
    403,
    "FORBIDDEN",
    "You do not have permission to perform this action",
  );

export const reporteeIds = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
) => {
  const teams = await tx.teamMember.findMany({
    where: { organizationId: actor.organizationId, userId: actor.userId },
    select: { teamId: true },
  });
  const members = await tx.teamMember.findMany({
    where: {
      organizationId: actor.organizationId,
      teamId: { in: teams.map(({ teamId }) => teamId) },
    },
    select: { userId: true },
  });
  return [...new Set([actor.userId, ...members.map(({ userId }) => userId)])];
};

/** The only rule for who sees which lead. Hard Copy uses it too, for the students of those leads. */
export const leadReach = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
): Promise<LeadReach> => {
  if (actor.scope === "NONE") throw forbidden();
  const currentUser = await tx.user.findFirst({
    where: { id: actor.userId, organizationId: actor.organizationId },
    select: { role: true, managedBranches: { where: { isActive: true }, select: { id: true } } },
  });
  if (currentUser?.role === "CRM_ORGANIZATION_ADMIN") return { kind: "ALL" };
  if (currentUser?.managedBranches?.length) return { kind: "BRANCHES", branchIds: currentUser.managedBranches.map(({ id }) => id) };
  if (actor.workspaceType === "INTERNAL" && currentUser?.role === "COUNSELLOR") return { kind: "ASSIGNED", userId: actor.userId };
  if (actor.scope === "ALL") return { kind: "ALL" };
  return { kind: "PEOPLE", userIds: actor.scope === "TEAM" ? await reporteeIds(tx, actor) : [actor.userId] };
};

export const leadScopeWhere = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
): Promise<Prisma.LeadWhereInput> => {
  const reach = await leadReach(tx, actor);
  switch (reach.kind) {
    case "ALL":
      return {};
    case "BRANCHES":
      return { branchId: { in: reach.branchIds } };
    case "ASSIGNED":
      return { assignedToId: reach.userId };
    case "PEOPLE":
      return { OR: [{ ownerId: { in: reach.userIds } }, { assignedToId: { in: reach.userIds } }] };
  }
};

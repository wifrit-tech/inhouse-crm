import type { AuthRequest } from "../../middleware/require-auth.js";
import type { Request } from "express";
import { tenantPrisma } from "../prisma.js";
export const recordOwnerFilter = async (
  req: Request,
  scope = (req as AuthRequest & { recordScope?: string }).recordScope ?? "SELF",
) => {
  const auth = (req as AuthRequest).auth!;
  if (scope === "ALL") return {};

  if (scope === "SELF") return { ownerId: auth.userId };

  if (scope === "TEAM") {
    const teams = await tenantPrisma.teamMember.findMany({
      where: {
        userId: auth.userId,
        team: { organizationId: auth.organizationId },
      },
      select: { teamId: true },
    });
    const members = await tenantPrisma.teamMember.findMany({
      where: {
        teamId: { in: teams.map((team) => team.teamId) },
        team: { organizationId: auth.organizationId },
      },
      select: { userId: true },
    });
    return {
      ownerId: {
        in: [
          ...new Set([auth.userId, ...members.map((member) => member.userId)]),
        ],
      },
    };
  }
  return { ownerId: "__no_record_access__" };
};

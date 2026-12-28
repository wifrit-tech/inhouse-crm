import type { CrmPermission } from "@crm/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";

/** The web app shows the Lead Dashboard as the home page for this role code; see isLeadManager in nav-access.ts. */
export const LEAD_MANAGER_ROLE_CODE = "lead_manager";

export const leadManagerPermissions: readonly CrmPermission[] = [
  "leads:read",
  "leads:create",
  "leads:update",
  "leads:assign",
  "leads:mark-lost",
  "leads:import",
  "leads:export",
  "reports:read",
];

/** Adds the Lead Manager role once and never changes an existing one. Call it inside a transaction. */
export const seedLeadManagerRole = async (
  tx: Pick<PrismaClient, "$executeRaw" | "customRole">,
  organizationId: string,
) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  const existing = await tx.customRole.findFirst({
    where: {
      organizationId,
      OR: [{ code: LEAD_MANAGER_ROLE_CODE }, { name: "Lead Manager" }],
    },
    select: { id: true },
  });
  if (existing) return false;
  await tx.customRole.create({
    data: {
      organizationId,
      name: "Lead Manager",
      code: LEAD_MANAGER_ROLE_CODE,
      description: "Manages all leads and starts on the Lead Dashboard",
      grants: {
        create: leadManagerPermissions.map((permission) => ({
          permission,
          scope: "ALL" as const,
        })),
      },
    },
  });
  return true;
};

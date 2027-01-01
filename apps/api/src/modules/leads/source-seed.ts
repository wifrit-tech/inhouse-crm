import { DROPDOWNS, LEAD_SOURCE_VALUES } from "@crm/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";

/** Codes match LEAD_SOURCE_VALUES, so an imported lead shows the same source as a manual one. */
export const defaultLeadSources: ReadonlyArray<{
  code: (typeof LEAD_SOURCE_VALUES)[number];
  name: string;
  sortOrder: number;
}> = LEAD_SOURCE_VALUES.map((code, index) => ({ code, name: DROPDOWNS["lead-source"].options[code], sortOrder: index + 1 }));

/** Adds only missing sources. Call it inside a transaction. */
export const seedLeadSources = async (
  tx: Pick<PrismaClient, "$executeRaw" | "leadSource">,
  organizationId: string,
) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return tx.leadSource.createMany({
    data: defaultLeadSources.map((source) => ({ ...source, organizationId })),
    skipDuplicates: true,
  });
};

import type { LEAD_SOURCE_VALUES } from "@crm/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";

/** Codes match LEAD_SOURCE_VALUES, so an imported lead shows the same source as a manual one. */
export const defaultLeadSources: ReadonlyArray<{
  code: (typeof LEAD_SOURCE_VALUES)[number];
  name: string;
}> = [
  { code: "MANUAL", name: "Manual" },
  { code: "WEBSITE", name: "Website" },
  { code: "ADS", name: "Ads" },
  { code: "WHATSAPP", name: "WhatsApp" },
  { code: "META_ADS", name: "Meta Ads" },
  { code: "REFERRAL", name: "Referral" },
  { code: "OTHER", name: "Other" },
  { code: "YOUTUBE", name: "YouTube" },
  { code: "INSTAGRAM", name: "Instagram" },
  { code: "FACEBOOK", name: "Facebook" },
];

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

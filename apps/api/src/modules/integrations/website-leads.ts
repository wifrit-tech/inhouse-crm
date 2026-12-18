import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { normalizeLeadEmail, normalizeLeadPhone } from "@crm/shared";
import { decryptSecret } from "../../lib/mfa.js";
import { listActiveOrganizationIds, tenantTransaction } from "../../lib/prisma.js";
import { ingestExternalLead } from "./ingestion.js";
import type { NormalizedExternalLead } from "./schemas.js";
import { z } from "zod";

export const websiteLeadWebhookSchema = z.object({
  site_id: z.string().trim().min(1).max(255),
  external_lead_id: z.string().trim().min(1).max(255).optional(),
  name: z.string().trim().max(160).optional(),
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(100).optional(),
  course: z.string().trim().max(160).optional(),
  campaign: z.string().trim().max(2048).optional(),
  message: z.string().max(8192).optional(),
});

type WebsiteConnection = {
  id: string;
  organizationId: string;
  workspaceType: string;
  active: boolean;
  secretEncrypted: string | null;
};
type WebsiteIngest = typeof ingestExternalLead;
type TenantRunner = typeof tenantTransaction;
type OrganizationLister = typeof listActiveOrganizationIds;

export const findWebsiteConnection = async (
  siteId: string,
  runTenantTransaction: TenantRunner = tenantTransaction,
  listOrganizations: OrganizationLister = listActiveOrganizationIds,
): Promise<WebsiteConnection | null> => {
  for (const organizationId of await listOrganizations()) {
    const connection = await runTenantTransaction(organizationId, (tx) =>
      tx.integrationConnection.findFirst({
        where: { platform: "WEBSITE", externalAccountId: siteId },
        select: {
          id: true,
          organizationId: true,
          active: true,
          secretEncrypted: true,
          organization: { select: { workspaceType: true } },
        },
      }),
    );
    if (connection)
      return {
        id: connection.id,
        organizationId: connection.organizationId,
        workspaceType: connection.organization.workspaceType,
        active: connection.active,
        secretEncrypted: connection.secretEncrypted,
      };
  }
  return null;
};

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
export const websiteKeyMatches = (supplied: string, expected: string) =>
  timingSafeEqual(digest(supplied), digest(expected));
const hashId = (value: string) => digest(value).toString("hex").slice(0, 16);
const defaultLog = (status: number, siteHash: string, leadHash: string) =>
  console.info("WEBSITE_LEADS", status, siteHash, leadHash);

export type WebsiteWebhookOptions = {
  findConnection?: (siteId: string) => Promise<WebsiteConnection | null>;
  decrypt?: (encrypted: string) => string;
  ingest?: WebsiteIngest;
  logStatus?: (status: number, siteIdHash: string, leadIdHash: string) => void;
};

const respond = (res: Response, status: number, success: boolean) =>
  res.status(status).json({ success });

export const createWebsiteLeadWebhookHandler = (
  options: WebsiteWebhookOptions = {},
): RequestHandler => async (req: Request, res: Response) => {
  const logger = options.logStatus ?? defaultLog;
  const log = (status: number, siteId?: string, leadId?: string) => {
    try { logger(status, siteId ? hashId(siteId) : "-", leadId ? hashId(leadId) : "-"); } catch { /* logging cannot affect processing */ }
  };
  const parsed = websiteLeadWebhookSchema.safeParse(req.body);
  if (!parsed.success) { log(400); respond(res, 400, false); return; }
  const payload = parsed.data;
  const phone = payload.phone ? normalizeLeadPhone(payload.phone) : undefined;
  const email = payload.email ? normalizeLeadEmail(payload.email) ?? undefined : undefined;
  const suppliedId = payload.external_lead_id;
  const externalLeadId = suppliedId ?? createHash("sha256")
    .update(JSON.stringify([payload.site_id, phone ?? "", email ?? ""]), "utf8")
    .digest("hex");
  try {
    const connection = await (options.findConnection ?? findWebsiteConnection)(payload.site_id);
    let expected: string | undefined;
    if (connection?.active && connection.secretEncrypted) {
      try { expected = (options.decrypt ?? decryptSecret)(connection.secretEncrypted); } catch { /* generic auth failure */ }
    }
    const supplied = req.get("X-Webhook-Key") ?? "";
    if (!connection?.active || !expected || !websiteKeyMatches(supplied, expected)) {
      log(401, payload.site_id, externalLeadId); respond(res, 401, false); return;
    }
    const invalidContact = (!phone && !email) || Boolean(payload.phone && !phone);
    const normalized: NormalizedExternalLead = {
      platform: "WEBSITE",
      externalLeadId,
      name: payload.name || email || phone || "Website lead",
      ...(!invalidContact && phone ? { phone } : {}),
      ...(!invalidContact && email ? { email } : {}),
      ...(payload.course ? { course: payload.course } : {}),
      campaign: `website:${payload.campaign || "direct"}`.slice(0, 160),
    };
    await (options.ingest ?? ingestExternalLead)(
      {
        id: connection.id,
        organizationId: connection.organizationId,
        workspaceType: connection.workspaceType,
      },
      normalized,
    );
    log(200, payload.site_id, externalLeadId); respond(res, 200, true);
  } catch {
    log(500, payload.site_id, externalLeadId); respond(res, 500, false);
  }
};

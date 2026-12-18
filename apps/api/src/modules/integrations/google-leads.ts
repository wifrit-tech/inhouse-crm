import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { normalizeLeadPhone } from "@crm/shared";
import { decryptSecret } from "../../lib/mfa.js";
import { listActiveOrganizationIds, tenantTransaction } from "../../lib/prisma.js";
import { ingestExternalLead } from "./ingestion.js";
import type { NormalizedExternalLead } from "./schemas.js";
import { z } from "zod";

const googleIdSchema = z.union([
  z.string().trim().min(1).max(255),
  z.number().int().safe(),
]);

export const googleLeadWebhookSchema = z.object({
  lead_id: z.string().trim().min(1).max(255),
  form_id: googleIdSchema,
  campaign_id: googleIdSchema.optional(),
  google_key: z.string().min(1).max(4096),
  is_test: z.boolean().optional(),
  api_version: z.union([z.string().max(64), z.number().int().safe()]).optional(),
  user_column_data: z.array(z.object({
    column_id: z.string().trim().min(1).max(255),
    column_name: z.string().trim().max(255).optional(),
    string_value: z.string().max(8192),
  })).max(100),
});

export type GoogleLeadWebhookPayload = z.infer<typeof googleLeadWebhookSchema>;

export type GoogleLeadConnection = {
  id: string;
  organizationId: string;
  workspaceType: string;
  active: boolean;
  secretEncrypted: string | null;
};

type TenantTransactionRunner = typeof tenantTransaction;
type OrganizationLister = typeof listActiveOrganizationIds;
type GoogleIngest = typeof ingestExternalLead;

export const findGoogleLeadConnection = async (
  formId: string,
  runTenantTransaction: TenantTransactionRunner = tenantTransaction,
  listOrganizations: OrganizationLister = listActiveOrganizationIds,
): Promise<GoogleLeadConnection | null> => {
  for (const organizationId of await listOrganizations()) {
    const connection = await runTenantTransaction(organizationId, (tx) =>
      tx.integrationConnection.findFirst({
        where: { platform: "GOOGLE", externalAccountId: formId },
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

const columnKey = (value: string) => value.trim().toUpperCase();

const readColumn = (fields: GoogleLeadWebhookPayload["user_column_data"], keys: string[]) => {
  const normalizedKeys = new Set(keys.map(columnKey));
  const value = fields.find((field) =>
    normalizedKeys.has(columnKey(field.column_id)) ||
    (field.column_name !== undefined && normalizedKeys.has(columnKey(field.column_name))),
  )?.string_value.trim();
  return value || undefined;
};

const configuredCourseKeys = () =>
  (process.env.GOOGLE_COURSE_FIELD_KEYS ?? "course,course_name,interested_course")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean);

export const mapGoogleLead = (
  payload: GoogleLeadWebhookPayload,
  courseFieldKeys = configuredCourseKeys(),
): Omit<NormalizedExternalLead, "platform" | "externalLeadId"> => {
  const fields = payload.user_column_data;
  const fullName = readColumn(fields, ["FULL_NAME"]);
  const firstName = readColumn(fields, ["FIRST_NAME"]);
  const lastName = readColumn(fields, ["LAST_NAME"]);
  const name = fullName || [firstName, lastName].filter(Boolean).join(" ");
  const phone = normalizeLeadPhone(readColumn(fields, ["PHONE_NUMBER"]));
  const email = readColumn(fields, ["EMAIL"]);
  const course = courseFieldKeys
    .map((key) => readColumn(fields, [key]))
    .find(Boolean);

  const campaignId = payload.campaign_id === undefined
    ? undefined
    : String(payload.campaign_id);
  const marker = payload.is_test ? "GOOGLE_TEST" : undefined;
  const campaignBase = campaignId === undefined ? "google" : `google:${campaignId}`;
  const campaign = marker
    ? `${campaignBase.slice(0, 160 - marker.length - 1)}:${marker}`
    : campaignId === undefined
      ? undefined
      : campaignBase.slice(0, 160);

  return {
    name,
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(course ? { course } : {}),
    ...(campaign ? { campaign } : {}),
  };
};

const keyDigest = (key: string) => createHash("sha256").update(key, "utf8").digest();

export const googleKeyMatches = (supplied: string, expected: string) =>
  timingSafeEqual(keyDigest(supplied), keyDigest(expected));

export type GoogleWebhookHandlerOptions = {
  findConnection?: (formId: string) => Promise<GoogleLeadConnection | null>;
  decrypt?: (secretEncrypted: string) => string;
  ingest?: GoogleIngest;
  courseFieldKeys?: string[];
  logStatus?: (status: number, formIdHash: string, leadIdHash: string) => void;
};

const hashId = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 16);
const defaultStatusLog = (status: number, formIdHash: string, leadIdHash: string) =>
  console.info("GOOGLE_LEADS", status, formIdHash, leadIdHash);

const safeLog = (
  logger: NonNullable<GoogleWebhookHandlerOptions["logStatus"]>,
  status: number,
  formId?: string,
  leadId?: string,
) => {
  try {
    logger(status, formId ? hashId(formId) : "-", leadId ? hashId(leadId) : "-");
  } catch {
    // Logging must never affect webhook processing.
  }
};

const json = (res: Response, status: number, body: { success: boolean }) =>
  res.status(status).json(body);

export const createGoogleLeadWebhookHandler = (
  options: GoogleWebhookHandlerOptions = {},
): RequestHandler => {
  const logger = options.logStatus ?? defaultStatusLog;
  const findConnection = options.findConnection ?? findGoogleLeadConnection;
  const decrypt = options.decrypt ?? decryptSecret;
  const ingest = options.ingest ?? ingestExternalLead;

  return async (req: Request, res: Response) => {
    const parsed = googleLeadWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      safeLog(logger, 400);
      json(res, 400, { success: false });
      return;
    }

    const payload = parsed.data;
    const formId = String(payload.form_id);
    try {
      const connection = await findConnection(formId);
      if (!connection?.active || !connection.secretEncrypted) {
        safeLog(logger, 401, formId, payload.lead_id);
        json(res, 401, { success: false });
        return;
      }

      let expectedKey: string;
      try {
        expectedKey = decrypt(connection.secretEncrypted);
      } catch {
        safeLog(logger, 401, formId, payload.lead_id);
        json(res, 401, { success: false });
        return;
      }
      if (!googleKeyMatches(payload.google_key, expectedKey)) {
        safeLog(logger, 401, formId, payload.lead_id);
        json(res, 401, { success: false });
        return;
      }

      const mapped = mapGoogleLead(payload, options.courseFieldKeys);
      const normalized = {
        platform: "GOOGLE" as const,
        externalLeadId: payload.lead_id,
        ...mapped,
      };
      await ingest(
        {
          id: connection.id,
          organizationId: connection.organizationId,
          workspaceType: connection.workspaceType,
        },
        normalized,
      );
      safeLog(logger, 200, formId, payload.lead_id);
      json(res, 200, { success: true });
    } catch {
      safeLog(logger, 500, formId, payload.lead_id);
      json(res, 500, { success: false });
    }
  };
};

import { createHash } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { normalizeLeadPhone } from "@crm/shared";
import { listActiveOrganizationIds, tenantTransaction } from "../../lib/prisma.js";
import { addLeadNote, type RequestActor } from "../leads/service.js";
import { ingestExternalLead } from "./ingestion.js";
import {
  verifyMetaHandshakeToken,
  verifyMetaWebhookSignature,
} from "./meta-webhook.js";
import { z } from "zod";

const providerIdSchema = z.union([
  z.string().trim().min(1).max(255),
  z.number().int().safe().transform(String),
]);

const whatsappMessageSchema = z.object({
  id: z.string().trim().min(1).max(255),
  from: z.string().trim().min(1).max(255).optional(),
  text: z.object({ body: z.string().max(20_000) }).passthrough().optional(),
  referral: z.object({
    ad_id: providerIdSchema.optional(),
  }).passthrough().optional(),
}).passthrough();

const whatsappValueSchema = z.object({
  metadata: z.object({ phone_number_id: providerIdSchema }).passthrough(),
  contacts: z.array(z.object({
    wa_id: z.string().trim().min(1).max(255).optional(),
    profile: z.object({ name: z.string().trim().max(255).optional() }).passthrough().optional(),
  }).passthrough()).max(100).optional(),
  messages: z.array(whatsappMessageSchema).max(100).optional(),
}).passthrough();

const whatsappEnvelopeSchema = z.object({
  object: z.string().optional(),
  entry: z.array(z.object({
    changes: z.array(z.object({ field: z.string(), value: z.unknown() }).passthrough()).max(100).optional(),
  }).passthrough()).max(100).optional(),
}).passthrough();

export type WhatsAppWebhookValue = z.infer<typeof whatsappValueSchema>;
export type WhatsAppWebhookMessage = z.infer<typeof whatsappMessageSchema>;

export type WhatsAppConnection = {
  id: string;
  organizationId: string;
  workspaceType: string;
  defaultOwnerId: string;
  active: boolean;
};

type TenantTransactionRunner = typeof tenantTransaction;
type OrganizationLister = typeof listActiveOrganizationIds;
type WhatsAppIngest = typeof ingestExternalLead;
type LeadNoteWriter = typeof addLeadNote;

export const findWhatsAppConnection = async (
  phoneNumberId: string,
  runTenantTransaction: TenantTransactionRunner = tenantTransaction,
  listOrganizations: OrganizationLister = listActiveOrganizationIds,
): Promise<WhatsAppConnection | null> => {
  for (const organizationId of await listOrganizations()) {
    const connection = await runTenantTransaction(organizationId, (tx) =>
      tx.integrationConnection.findFirst({
        where: { platform: "WHATSAPP", externalAccountId: phoneNumberId },
        select: {
          id: true,
          organizationId: true,
          defaultOwnerId: true,
          active: true,
          organization: { select: { workspaceType: true } },
        },
      }),
    );
    if (connection)
      return {
        id: connection.id,
        organizationId: connection.organizationId,
        workspaceType: connection.organization.workspaceType,
        defaultOwnerId: connection.defaultOwnerId,
        active: connection.active,
      };
  }
  return null;
};

export const mapWhatsAppMessage = (
  value: WhatsAppWebhookValue,
  message: WhatsAppWebhookMessage,
) => {
  const contact = value.contacts?.find((candidate) =>
    !message.from ||
    !candidate.wa_id ||
    normalizeLeadPhone(candidate.wa_id) === normalizeLeadPhone(message.from),
  );
  const adId = message.referral?.ad_id;
  const campaignId = adId === undefined ? "unknown" : String(adId).trim();
  const campaign = `whatsapp:${campaignId || "unknown"}`.slice(0, 160);
  const phone = normalizeLeadPhone(message.from);
  return {
    platform: "WHATSAPP" as const,
    externalLeadId: message.id,
    name: contact?.profile?.name || "WhatsApp Lead",
    ...(phone ? { phone } : {}),
    campaign,
  };
};

const sanitizeMessageText = (value: string | undefined) =>
  value
    ?.replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 2_000) || undefined;

const hashId = (value: string) =>
  createHash("sha256").update(value).digest("hex").slice(0, 16);

const defaultStatusLog = (status: number, phoneNumberIdHash: string, messageIdHash: string) =>
  console.info("WHATSAPP_LEADS", status, phoneNumberIdHash, messageIdHash);

export type WhatsAppWebhookHandlerOptions = {
  findConnection?: (phoneNumberId: string) => Promise<WhatsAppConnection | null>;
  ingest?: WhatsAppIngest;
  addNote?: LeadNoteWriter;
  logStatus?: (status: number, phoneNumberIdHash: string, messageIdHash: string) => void;
};

const safeLog = (
  logger: NonNullable<WhatsAppWebhookHandlerOptions["logStatus"]>,
  status: number,
  phoneNumberId?: string,
  messageId?: string,
) => {
  try {
    logger(status, phoneNumberId ? hashId(phoneNumberId) : "-", messageId ? hashId(messageId) : "-");
  } catch {
    // Logging must never affect webhook processing.
  }
};

const json = (res: Response, status: number, body: { success: boolean }) =>
  res.status(status).json(body);

export const createWhatsAppHandshakeHandler = (
  verifyToken: string | undefined,
): RequestHandler => (req, res) => {
  const mode = req.query["hub.mode"];
  const suppliedToken = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (
    mode === "subscribe" &&
    typeof challenge === "string" &&
    verifyMetaHandshakeToken(
      typeof suppliedToken === "string" ? suppliedToken : undefined,
      verifyToken,
    )
  ) {
    res.type("text/plain").status(200).send(challenge);
    return;
  }
  res.sendStatus(403);
};

export const createWhatsAppWebhookHandler = (
  appSecret: string | undefined,
  options: WhatsAppWebhookHandlerOptions = {},
): RequestHandler => {
  const logger = options.logStatus ?? defaultStatusLog;
  const findConnection = options.findConnection ?? findWhatsAppConnection;
  const ingest = options.ingest ?? ingestExternalLead;
  const addNote = options.addNote ?? addLeadNote;

  return async (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifyMetaWebhookSignature(rawBody, req.get("x-hub-signature-256"), appSecret)) {
      safeLog(logger, 401);
      json(res, 401, { success: false });
      return;
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody.toString("utf8"));
    } catch {
      safeLog(logger, 400);
      json(res, 400, { success: false });
      return;
    }
    const envelope = whatsappEnvelopeSchema.safeParse(body);
    if (!envelope.success) {
      safeLog(logger, 400);
      json(res, 400, { success: false });
      return;
    }

    let currentPhoneNumberId: string | undefined;
    let currentMessageId: string | undefined;
    try {
      for (const entry of envelope.data.entry ?? []) {
        for (const change of entry.changes ?? []) {
          if (change.field !== "messages") continue;
          const parsedValue = whatsappValueSchema.safeParse(change.value);
          if (!parsedValue.success) {
            safeLog(logger, 400);
            json(res, 400, { success: false });
            return;
          }
          const value = parsedValue.data;
          currentPhoneNumberId = String(value.metadata.phone_number_id);
          const connection = await findConnection(currentPhoneNumberId);
          if (!connection?.active) {
            safeLog(logger, 200, currentPhoneNumberId);
            continue;
          }

          for (const message of value.messages ?? []) {
            if (!message.referral) continue;
            currentMessageId = message.id;
            const mapped = mapWhatsAppMessage(value, message);
            const result = await ingest(
              {
                id: connection.id,
                organizationId: connection.organizationId,
                workspaceType: connection.workspaceType,
              },
              mapped,
            );
            if (
              result.status !== "IGNORED_DUPLICATE_EVENT" &&
              result.status !== "REJECTED_INVALID" &&
              message.text?.body
            ) {
              const content = sanitizeMessageText(message.text.body);
              if (content) {
                const actor: RequestActor = {
                  organizationId: connection.organizationId,
                  userId: connection.defaultOwnerId,
                  workspaceType: connection.workspaceType,
                  scope: "ALL",
                };
                await addNote(actor, result.leadId, { content });
              }
            }
            safeLog(logger, 200, currentPhoneNumberId, currentMessageId);
          }
        }
      }
      json(res, 200, { success: true });
    } catch {
      safeLog(logger, 500, currentPhoneNumberId, currentMessageId);
      json(res, 500, { success: false });
    }
  };
};

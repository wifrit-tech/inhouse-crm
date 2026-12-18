import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { decryptSecret } from "../../lib/mfa.js";
import { META_GRAPH_FETCH_TIMEOUT_MS } from "../../lib/tokens.js";
import {
  listActiveOrganizationIds,
  tenantTransaction,
} from "../../lib/prisma.js";
import type { NormalizedExternalLead } from "./schemas.js";

const nonEmptyString = z.string().trim().min(1).max(255);
const providerIdString = z.string().trim().min(1).max(255);

const numericProviderIdFields = new Set([
  "leadgen_id",
  "page_id",
  "form_id",
  "ad_id",
]);

export const preserveMetaNumericIds = (json: string) => {
  let index = 0;
  let output = "";
  while (index < json.length) {
    if (json[index] !== '"') {
      output += json[index];
      index += 1;
      continue;
    }
    const start = index;
    index += 1;
    while (index < json.length) {
      if (json[index] === "\\") {
        index += 2;
        continue;
      }
      if (json[index] === '"') break;
      index += 1;
    }
    const end = Math.min(index + 1, json.length);
    const token = json.slice(start, end);
    let key: unknown;
    try {
      key = JSON.parse(token);
    } catch {
      output += token;
      index = end;
      continue;
    }
    if (typeof key === "string" && numericProviderIdFields.has(key)) {
      let valueStart = end;
      while (/\s/.test(json[valueStart] ?? "")) valueStart += 1;
      if (json[valueStart] === ":") {
        valueStart += 1;
        while (/\s/.test(json[valueStart] ?? "")) valueStart += 1;
        let valueEnd = valueStart;
        while (/\d/.test(json[valueEnd] ?? "")) valueEnd += 1;
        if (
          valueEnd > valueStart &&
          !/[.eE]/.test(json[valueEnd] ?? "") &&
          /[\s,}\]]/.test(json[valueEnd] ?? "}")
        ) {
          output += `${json.slice(start, valueStart)}"${json.slice(valueStart, valueEnd)}"`;
          index = valueEnd;
          continue;
        }
      }
    }
    output += token;
    index = end;
  }
  return output;
};

export const metaWebhookEnvelopeSchema = z
  .object({
    object: z.string().optional(),
    entry: z
      .array(
        z
          .object({
            changes: z
              .array(
                z.object({ field: z.string(), value: z.unknown() }).passthrough(),
              )
              .optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

export const metaLeadgenChangeSchema = z
  .object({
    leadgen_id: nonEmptyString,
    page_id: nonEmptyString,
    form_id: providerIdString.optional(),
    ad_id: providerIdString.optional(),
    created_time: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();

const metaGraphLeadSchema = z
  .object({
    field_data: z.array(
      z
        .object({
          name: z.string(),
          values: z.array(z.unknown()).optional(),
          value: z.unknown().optional(),
        })
        .passthrough(),
    ),
    form_id: z.string().optional(),
    ad_id: z.string().optional(),
    campaign_name: z.string().optional(),
    ad_name: z.string().optional(),
    form_name: z.string().optional(),
    created_time: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();

export type MetaGraphLead = z.infer<typeof metaGraphLeadSchema>;

export interface MetaGraphClient {
  fetchLead(
    accessToken: string,
    leadgenId: string,
  ): Promise<MetaGraphLead>;
}

export class MetaWebhookError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "MetaWebhookError";
  }
}

export const verifyMetaWebhookSignature = (
  rawBody: Buffer,
  header: string | undefined,
  appSecret: string | undefined,
) => {
  if (!header || !appSecret || !/^sha256=[a-f\d]{64}$/i.test(header))
    return false;
  const supplied = Buffer.from(header.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
};

export const verifyMetaHandshakeToken = (
  supplied: string | undefined,
  expected: string | undefined,
) => {
  if (!supplied || !expected) return false;
  const actualBytes = Buffer.from(supplied, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return (
    actualBytes.length === expectedBytes.length &&
    timingSafeEqual(actualBytes, expectedBytes)
  );
};

export const createMetaGraphClient = (options: {
  version?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
} = {}): MetaGraphClient => ({
  fetchLead: async (accessToken, leadgenId) => {
    const version = options.version ?? process.env.META_GRAPH_VERSION;
    if (!version || !/^v\d+\.\d+$/.test(version))
      throw new MetaWebhookError("META_GRAPH_VERSION_INVALID");

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      options.timeoutMs ?? META_GRAPH_FETCH_TIMEOUT_MS,
    );
    try {
      const response = await (options.fetchImpl ?? fetch)(
        `https://graph.facebook.com/${version}/${encodeURIComponent(leadgenId)}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        },
      );
      if (!response.ok)
        throw new MetaWebhookError("META_GRAPH_HTTP_ERROR");
      const parsed = metaGraphLeadSchema.safeParse(await response.json());
      if (!parsed.success)
        throw new MetaWebhookError("META_GRAPH_RESPONSE_INVALID");
      return parsed.data;
    } catch (error) {
      if (error instanceof MetaWebhookError) throw error;
      if (controller.signal.aborted)
        throw new MetaWebhookError("META_GRAPH_TIMEOUT");
      throw new MetaWebhookError("META_GRAPH_FETCH_FAILED");
    } finally {
      clearTimeout(timer);
    }
  },
});

const firstText = (value: unknown): string | undefined => {
  const text = typeof value === "string" ? value.trim() : "";
  return text || undefined;
};

const fieldValue = (
  fields: MetaGraphLead["field_data"],
  fieldName: string,
) => {
  const field = fields.find(
    (candidate) => candidate.name.toLowerCase() === fieldName.toLowerCase(),
  );
  return firstText(field?.values?.[0] ?? field?.value);
};

export const mapMetaGraphLead = (
  lead: MetaGraphLead,
  courseFieldKeys: string[] = (process.env.META_COURSE_FIELD_KEYS ??
    "course,course_name,interested_course")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean),
): Omit<NormalizedExternalLead, "platform" | "externalLeadId"> => {
  const fields = lead.field_data;
  const fullName = fieldValue(fields, "full_name");
  const firstName = fieldValue(fields, "first_name");
  const lastName = fieldValue(fields, "last_name");
  const name = fullName || [firstName, lastName].filter(Boolean).join(" ");
  const phone = fieldValue(fields, "phone_number");
  const email = fieldValue(fields, "email");
  const course = courseFieldKeys
    .map((key) => fieldValue(fields, key))
    .find(Boolean);
  const campaign =
    firstText(lead.campaign_name) ??
    firstText(lead.ad_name) ??
    firstText(lead.form_name);

  return {
    name,
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(course ? { course } : {}),
    ...(campaign ? { campaign } : {}),
  };
};

export type MetaConnectionReference = {
  id: string;
  organizationId: string;
};

export type PersistMetaEventResult =
  | { status: "RECORDED"; connection: MetaConnectionReference }
  | { status: "DUPLICATE"; connection: MetaConnectionReference }
  | { status: "UNKNOWN_OR_INACTIVE" };

type TenantTransactionRunner = typeof tenantTransaction;
type OrganizationLister = typeof listActiveOrganizationIds;

export const persistMetaWebhookEvent = async (
  pageId: string,
  leadgenId: string,
  runTenantTransaction: TenantTransactionRunner = tenantTransaction,
  listOrganizations: OrganizationLister = listActiveOrganizationIds,
): Promise<PersistMetaEventResult> => {
  const organizationIds = await listOrganizations();
  for (const organizationId of organizationIds) {
    const result = await runTenantTransaction(organizationId, async (tx) => {
      const connection = await tx.integrationConnection.findFirst({
        where: { platform: "META", externalAccountId: pageId },
        select: { id: true, organizationId: true, active: true },
      });
      if (!connection) return null;
      if (!connection.active) return { status: "UNKNOWN_OR_INACTIVE" } as const;

      const inserted = await tx.metaWebhookEvent.createMany({
        data: [{
          organizationId: connection.organizationId,
          connectionId: connection.id,
          externalEventId: leadgenId,
        }],
        skipDuplicates: true,
      });
      return {
        status: inserted.count === 1 ? "RECORDED" : "DUPLICATE",
        connection: {
          id: connection.id,
          organizationId: connection.organizationId,
        },
      } as const;
    });
    if (result) return result;
  }
  return { status: "UNKNOWN_OR_INACTIVE" };
};

export const accessTokenForConnection = (encryptedToken: string | null) => {
  if (!encryptedToken) throw new MetaWebhookError("META_ACCESS_TOKEN_MISSING");
  try {
    return decryptSecret(encryptedToken);
  } catch {
    throw new MetaWebhookError("META_ACCESS_TOKEN_DECRYPT_FAILED");
  }
};

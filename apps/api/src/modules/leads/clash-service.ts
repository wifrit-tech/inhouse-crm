import type { z } from "zod";
import {
  normalizeLeadPhone,
  type LEAD_CLASH_CHANNEL_VALUES,
  type listLeadClashAttemptsQuerySchema,
  type listLeadClashesQuerySchema,
} from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { LeadApiError } from "./http.js";
import { leadScopeWhere, permissionScope, type RequestActor } from "./service.js";

export const CLASH_VIEW_PERMISSION = "leads:clash-view";
export const CLASH_MESSAGE = "This lead already exists";

/** Clash Leads exists only in INTERNAL workspaces. SAAS organizations keep the plain duplicate check. */
export const isClashWorkspace = (workspaceType: string | null | undefined) => workspaceType === "INTERNAL";

type ClashSubmission = {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  course?: string | null;
  campaign?: string | null;
};

const submittedDetails = (input: ClashSubmission): Prisma.InputJsonObject =>
  Object.fromEntries(
    (["name", "phone", "email", "course", "campaign"] as const).flatMap((field) => {
      const value = input[field]?.trim();
      return value ? [[field, value.slice(0, 254)]] : [];
    }),
  );

/**
 * Records a blocked attempt on every lead that has this phone or email, and returns their IDs. Does nothing outside
 * INTERNAL workspaces. The existing lead's own details are never changed; the first attempt also makes it Hot.
 */
export const recordLeadClash = async (
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    workspaceType: string | null | undefined;
    channel: (typeof LEAD_CLASH_CHANNEL_VALUES)[number];
    /** Leave empty for integrations, which have no signed-in user. */
    attemptedById?: string;
    normalizedPhone: string | null;
    normalizedEmail: string | null;
    submitted: ClashSubmission;
  },
): Promise<string[]> => {
  if (!isClashWorkspace(input.workspaceType)) return [];
  const { organizationId, normalizedPhone, normalizedEmail } = input;
  const OR: Prisma.LeadWhereInput[] = [];
  if (normalizedPhone) OR.push({ normalizedPhone });
  if (normalizedEmail) OR.push({ normalizedEmail });
  if (!OR.length) return [];
  const leads = await tx.lead.findMany({
    where: { organizationId, OR },
    select: { id: true, normalizedPhone: true, normalizedEmail: true, clashCount: true, priority: true },
    // A fixed order, so two uploads that match the same two leads cannot block each other.
    orderBy: { id: "asc" },
  });
  for (const lead of leads) {
    const phoneMatches = Boolean(normalizedPhone) && lead.normalizedPhone === normalizedPhone;
    const emailMatches = Boolean(normalizedEmail) && lead.normalizedEmail === normalizedEmail;
    const matchedField = phoneMatches && emailMatches ? "PHONE_AND_EMAIL" : phoneMatches ? "PHONE" : "EMAIL";
    const attemptedById = input.attemptedById ?? null;
    const createdAt = new Date();
    await tx.lead.update({
      where: { id_organizationId: { id: lead.id, organizationId } },
      data: {
        clashCount: { increment: 1 },
        lastClashAt: createdAt,
        ...(lead.clashCount === 0 && lead.priority !== "URGENT" ? { priority: "HIGH" as const } : {}),
      },
    });
    await tx.leadClashAttempt.create({
      data: { organizationId, leadId: lead.id, channel: input.channel, matchedField, attemptedById, submitted: submittedDetails(input.submitted), createdAt },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: attemptedById,
        action: "lead.clash_recorded",
        recordType: "Lead",
        recordId: lead.id,
        metadata: { channel: input.channel, matchedField },
      },
    });
  }
  return leads.map(({ id }) => id);
};

/** Never logs the contact details of the attempt. */
export const logClashFailure = (organizationId: string, error: unknown) =>
  console.error("Lead clash could not be recorded", {
    organizationId,
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorCode: error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "UNKNOWN",
  });

export const canViewClashes = async (tx: Prisma.TransactionClient, actor: RequestActor) =>
  isClashWorkspace(actor.workspaceType) && (await permissionScope(tx, actor, CLASH_VIEW_PERMISSION)) !== "NONE";

/**
 * Leads the user can already open, narrowed by the scope of the clash permission. That permission alone, which an admin
 * may grant with ALL scope, never opens more leads or branches.
 */
const clashScopeWhere = async (tx: Prisma.TransactionClient, actor: RequestActor): Promise<Prisma.LeadWhereInput[]> => {
  const readScope = await permissionScope(tx, actor, "leads:read");
  if (!isClashWorkspace(actor.workspaceType) || readScope === "NONE")
    throw new LeadApiError(403, "FORBIDDEN", "You do not have permission to perform this action");
  return [await leadScopeWhere(tx, { ...actor, scope: readScope }), await leadScopeWhere(tx, actor)];
};

const attemptSelect = {
  id: true,
  channel: true,
  matchedField: true,
  submitted: true,
  createdAt: true,
  attemptedBy: { select: { id: true, name: true } },
} satisfies Prisma.LeadClashAttemptSelect;

const creatorSelect = {
  id: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
  assignedTo: { select: { id: true, name: true } },
} satisfies Prisma.LeadSelect;

/**
 * Adds who created each lead, from stored records only. Integrations save the connection's default owner as the creator,
 * so those leads get the platform in createdVia and no createdBy. Every integration event leaves one external reference,
 * and one that matched an existing lead also leaves an audit entry, so a reference without one created the lead.
 * Both stay empty for old leads whose creator was never stored.
 */
const withCreator = async <T extends { id: string; createdBy: { id: string; name: string } | null }>(
  tx: Prisma.TransactionClient,
  organizationId: string,
  leads: T[],
) => {
  const ids = leads.map(({ id }) => id);
  const references = await tx.externalLeadReference.findMany({
    where: { organizationId, leadId: { in: ids } },
    select: { leadId: true, platform: true },
  });
  const matches = references.length
    ? await tx.auditLog.findMany({
        where: { organizationId, action: "lead.external_match_recorded", recordType: "Lead", recordId: { in: ids } },
        select: { recordId: true, metadata: true },
      })
    : [];
  return leads.map((lead) => {
    const matched = matches.filter(({ recordId }) => recordId === lead.id).map(({ metadata }) =>
      metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata.platform : null);
    const createdVia = references.filter(({ leadId }) => leadId === lead.id).map(({ platform }) => platform)
      .find((platform, _index, all) =>
        all.filter((item) => item === platform).length > matched.filter((item) => item === platform).length) ?? null;
    return { ...lead, createdVia, createdBy: createdVia ? null : lead.createdBy };
  });
};

export const listClashLeads = (actor: RequestActor, input: z.infer<typeof listLeadClashesQuerySchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const digits = input.search ? normalizeLeadPhone(input.search) : null;
    const attempt: Prisma.LeadClashAttemptWhereInput = {
      ...(input.channel ? { channel: input.channel } : {}),
      ...(input.matchedField ? { matchedField: { in: [input.matchedField, "PHONE_AND_EMAIL"] } } : {}),
      ...(input.from || input.to
        ? { createdAt: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } }
        : {}),
    };
    const where: Prisma.LeadWhereInput = {
      organizationId,
      deletedAt: null,
      clashCount: { gt: 0 },
      AND: [
        ...(await clashScopeWhere(tx, actor)),
        ...(Object.keys(attempt).length ? [{ clashAttempts: { some: { organizationId, ...attempt } } }] : []),
        ...(input.search
          ? [{
              OR: [
                { name: { contains: input.search, mode: "insensitive" as const } },
                { phone: { contains: input.search } },
                { email: { contains: input.search, mode: "insensitive" as const } },
                ...(digits ? [{ normalizedPhone: { contains: digits } }] : []),
              ],
            }]
          : []),
      ],
    };
    const [total, leads] = await Promise.all([
      tx.lead.count({ where }),
      tx.lead.findMany({
        where,
        orderBy: [{ lastClashAt: "desc" }, { id: "desc" }],
        skip: (input.page - 1) * input.limit,
        take: input.limit,
        select: {
          ...creatorSelect,
          name: true,
          phone: true,
          email: true,
          lifecycleStatus: true,
          priority: true,
          clashCount: true,
          lastClashAt: true,
          assignedToId: true,
          // With filters on, this is the latest attempt that matches them.
          clashAttempts: { where: { organizationId, ...attempt }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: attemptSelect },
        },
      }),
    ]);
    return {
      items: (await withCreator(tx, organizationId, leads)).map(({ lifecycleStatus, clashAttempts, ...lead }) => ({
        ...lead,
        status: lifecycleStatus,
        latestAttempt: clashAttempts[0] ?? null,
      })),
      total,
      page: input.page,
      limit: input.limit,
    };
  });

export const listLeadClashAttempts = (
  actor: RequestActor,
  leadId: string,
  input: z.infer<typeof listLeadClashAttemptsQuerySchema>,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const lead = await tx.lead.findFirst({
      where: { id: leadId, organizationId, deletedAt: null, AND: await clashScopeWhere(tx, actor) },
      select: creatorSelect,
    });
    if (!lead) throw new LeadApiError(404, "LEAD_NOT_FOUND", "Lead not found");
    const where = { organizationId, leadId };
    const [total, items] = await Promise.all([
      tx.leadClashAttempt.count({ where }),
      tx.leadClashAttempt.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (input.page - 1) * input.limit,
        take: input.limit,
        select: attemptSelect,
      }),
    ]);
    const [details] = await withCreator(tx, organizationId, [lead]);
    return { lead: details, items, total, page: input.page, limit: input.limit };
  });

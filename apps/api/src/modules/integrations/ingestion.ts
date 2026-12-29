import {
  createCrmLeadSchema,
  normalizeLeadEmail,
  normalizeLeadPhone,
} from "@crm/shared";
import {
  Prisma,
  type Prisma as PrismaTypes,
} from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import {
  createIntegrationLeadInTransaction,
  type RequestActor,
} from "../leads/service.js";
import { recordLeadClash } from "../leads/clash-service.js";
import { LeadApiError } from "../leads/http.js";
import { buildExternalLeadKey } from "./external-lead-key.js";
import {
  normalizedExternalLeadSchema,
  type NormalizedExternalLead,
} from "./schemas.js";

type IntegrationConnectionRef = {
  id: string;
  organizationId: string;
  workspaceType?: string;
};
type IngestResult =
  | { status: "IGNORED_DUPLICATE_EVENT" }
  | { status: "REJECTED_INVALID" }
  | { status: "MATCHED_EXISTING"; leadId: string }
  | { status: "CREATED"; leadId: string };

const sourceForPlatform = {
  META: "META_ADS",
  GOOGLE: "ADS",
  WHATSAPP: "WHATSAPP",
  WEBSITE: "ADS",
} as const;

const isUniqueConflict = (
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002";

const EXTERNAL_LEAD_REFERENCE_UNIQUE_INDEX =
  "ExternalLeadReference_organizationId_platform_externalLeadI_key";

const isExternalLeadReferenceConflict = (error: unknown): boolean => {
  if (!isUniqueConflict(error)) return false;
  const target = error.meta?.target;
  if (target === EXTERNAL_LEAD_REFERENCE_UNIQUE_INDEX) return true;
  if (!Array.isArray(target)) return false;
  if (target.length === 1 && target[0] === EXTERNAL_LEAD_REFERENCE_UNIQUE_INDEX)
    return true;
  if (target.length !== 3 || !target.every((field) => typeof field === "string"))
    return false;
  const fields = target as string[];
  return (
    fields.length === 3 &&
    ["organizationId", "platform", "externalLeadId"].every((field) =>
      fields.includes(field),
    )
  );
};

const findExternalReference = (
  tx: PrismaTypes.TransactionClient,
  organizationId: string,
  platform: NormalizedExternalLead["platform"],
  externalLeadKey: string,
) =>
  tx.externalLeadReference.findFirst({
    where: {
      organizationId,
      platform,
      externalLeadId: externalLeadKey,
    },
    select: { id: true },
  });

const findMatchingLead = (
  tx: PrismaTypes.TransactionClient,
  organizationId: string,
  normalizedPhone: string | null,
  normalizedEmail: string | null,
) => {
  const OR: PrismaTypes.LeadWhereInput[] = [];
  if (normalizedPhone) OR.push({ normalizedPhone });
  if (normalizedEmail) OR.push({ normalizedEmail });
  if (!OR.length) return Promise.resolve(null);
  return tx.lead.findFirst({
    where: { organizationId, OR },
    select: { id: true },
  });
};

const writeReference = (
  tx: PrismaTypes.TransactionClient,
  organizationId: string,
  leadId: string,
  platform: NormalizedExternalLead["platform"],
  externalLeadKey: string,
) =>
  tx.externalLeadReference.create({
    data: {
      organizationId,
      leadId,
      platform,
      externalLeadId: externalLeadKey,
    },
  });

const recordExistingMatch = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  leadId: string,
  input: NormalizedExternalLead,
  externalLeadKey: string,
  source: (typeof sourceForPlatform)[keyof typeof sourceForPlatform],
) => {
  const metadata: Prisma.InputJsonObject = {
    source,
    platform: input.platform,
    campaign: input.campaign ?? null,
  };
  await tx.leadActivity.create({
    data: {
      organizationId: actor.organizationId,
      leadId,
      actorId: actor.userId,
      type: "UPDATED",
      metadata,
    },
  });
  await tx.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: "lead.external_match_recorded",
      recordType: "Lead",
      recordId: leadId,
      metadata,
    },
  });
  // Does nothing outside INTERNAL workspaces.
  await recordLeadClash(tx, {
    organizationId: actor.organizationId,
    workspaceType: actor.workspaceType,
    channel: input.platform,
    normalizedPhone: normalizeLeadPhone(input.phone),
    normalizedEmail: normalizeLeadEmail(input.email),
    submitted: input,
  });
  await writeReference(
    tx,
    actor.organizationId,
    leadId,
    input.platform,
    externalLeadKey,
  );
  return { status: "MATCHED_EXISTING", leadId } as const;
};

const loadConnection = async (
  tx: PrismaTypes.TransactionClient,
  connection: IntegrationConnectionRef,
) => {
  const loaded = await tx.integrationConnection.findFirst({
    where: {
      id: connection.id,
      organizationId: connection.organizationId,
      active: true,
    },
    select: {
      id: true,
      organizationId: true,
      platform: true,
      externalAccountId: true,
      defaultOwnerId: true,
      defaultAssignedToId: true,
      defaultBranchId: true,
      ...(connection.workspaceType === undefined
        ? { organization: { select: { workspaceType: true } } }
        : {}),
    },
  });
  if (!loaded) return null;
  const organizationWorkspaceType = (
    loaded as typeof loaded & {
      organization?: { workspaceType: string };
    }
  ).organization?.workspaceType;
  const workspaceType = connection.workspaceType ?? organizationWorkspaceType;
  if (workspaceType === undefined)
    throw new Error("WORKSPACE_TYPE_UNAVAILABLE");
  return { ...loaded, workspaceType };
};

const ingestInTransaction = async (
  tx: PrismaTypes.TransactionClient,
  connectionRef: IntegrationConnectionRef,
  input: NormalizedExternalLead,
  onWorkspaceType?: (workspaceType: string) => void,
): Promise<IngestResult> => {
  const connection = await loadConnection(tx, connectionRef);
  if (!connection)
    throw new LeadApiError(
      404,
      "INTEGRATION_CONNECTION_NOT_FOUND",
      "Integration connection not found",
    );
  onWorkspaceType?.(connection.workspaceType);
  if (connection.platform !== input.platform)
    return { status: "REJECTED_INVALID" };

  const externalLeadKey = buildExternalLeadKey({
    platform: input.platform,
    externalAccountId: connection.externalAccountId,
    externalLeadId: input.externalLeadId,
  });

  if (
    await findExternalReference(
      tx,
      connection.organizationId,
      input.platform,
      externalLeadKey,
    )
  )
    return { status: "IGNORED_DUPLICATE_EVENT" };

  const phone = normalizeLeadPhone(input.phone);
  const email = normalizeLeadEmail(input.email);
  const source = sourceForPlatform[input.platform];
  const purpose = input.purpose ?? "COURSE_ENQUIRY";
  const leadInput = createCrmLeadSchema.safeParse({
    name: input.name,
    phone,
    email,
    course: input.course,
    campaign: input.campaign,
    areaName: input.areaName,
    pincode: input.pincode,
    purpose,
    purposeNote: input.purposeNote,
    source,
    status: "NEW",
    ownerId: connection.defaultOwnerId,
    assignedToId: connection.defaultAssignedToId ?? undefined,
    branchId: connection.defaultBranchId ?? undefined,
  });
  if (!leadInput.success) return { status: "REJECTED_INVALID" };

  const actor: RequestActor = {
    organizationId: connection.organizationId,
    userId: connection.defaultOwnerId,
    workspaceType: connection.workspaceType,
    scope: "ALL",
  };
  const match = await findMatchingLead(
    tx,
    connection.organizationId,
    phone,
    email,
  );
  if (match)
    return recordExistingMatch(
      tx,
      actor,
      match.id,
      input,
      externalLeadKey,
      source,
    );

  const created = await createIntegrationLeadInTransaction(
    tx,
    actor,
    leadInput.data,
  );
  await writeReference(
    tx,
    connection.organizationId,
    created.id,
    input.platform,
    externalLeadKey,
  );
  return { status: "CREATED", leadId: created.id };
};

export const ingestExternalLeadInTransaction = async (
  tx: PrismaTypes.TransactionClient,
  connection: IntegrationConnectionRef,
  normalized: unknown,
  onWorkspaceType?: (workspaceType: string) => void,
): Promise<IngestResult> => {
  const parsed = normalizedExternalLeadSchema.safeParse(normalized);
  if (!parsed.success) return { status: "REJECTED_INVALID" };
  return ingestInTransaction(tx, connection, parsed.data, onWorkspaceType);
};

type TenantTransactionRunner = typeof tenantTransaction;

export const ingestExternalLead = async (
  connection: IntegrationConnectionRef,
  normalized: unknown,
  runTenantTransaction: TenantTransactionRunner = tenantTransaction,
): Promise<IngestResult> => {
  let resolvedWorkspaceType = connection.workspaceType;
  const connectionForAttempt = (): IntegrationConnectionRef => ({
    ...connection,
    ...(resolvedWorkspaceType === undefined
      ? {}
      : { workspaceType: resolvedWorkspaceType }),
  });
  const rememberWorkspaceType = (workspaceType: string) => {
    resolvedWorkspaceType = workspaceType;
  };
  try {
    return await runTenantTransaction(connection.organizationId, (tx) =>
      ingestExternalLeadInTransaction(
        tx,
        connectionForAttempt(),
        normalized,
        rememberWorkspaceType,
      ),
    );
  } catch (error) {
    if (!isUniqueConflict(error)) throw error;
    return runTenantTransaction(connection.organizationId, async (tx) => {
      const parsed = normalizedExternalLeadSchema.safeParse(normalized);
      if (!parsed.success) return { status: "REJECTED_INVALID" };
      const input = parsed.data;
      const persistedConnection = await loadConnection(tx, connectionForAttempt());
      if (!persistedConnection)
        throw new LeadApiError(
          404,
          "INTEGRATION_CONNECTION_NOT_FOUND",
          "Integration connection not found",
        );
      if (persistedConnection.platform !== input.platform)
        return { status: "REJECTED_INVALID" };
      const externalLeadKey = buildExternalLeadKey({
        platform: input.platform,
        externalAccountId: persistedConnection.externalAccountId,
        externalLeadId: input.externalLeadId,
      });
      if (isExternalLeadReferenceConflict(error)) {
        if (
          await findExternalReference(
            tx,
            persistedConnection.organizationId,
            input.platform,
            externalLeadKey,
          )
        )
          return { status: "IGNORED_DUPLICATE_EVENT" };
        throw error;
      }
      const phone = normalizeLeadPhone(input.phone);
      const email = normalizeLeadEmail(input.email);
      const match = await findMatchingLead(
        tx,
        persistedConnection.organizationId,
        phone,
        email,
      );
      if (!match) throw error;
      const actor: RequestActor = {
        organizationId: persistedConnection.organizationId,
        userId: persistedConnection.defaultOwnerId,
        workspaceType: persistedConnection.workspaceType,
        scope: "ALL",
      };
      return recordExistingMatch(
        tx,
        actor,
        match.id,
        input,
        externalLeadKey,
        sourceForPlatform[input.platform],
      );
    });
  }
};

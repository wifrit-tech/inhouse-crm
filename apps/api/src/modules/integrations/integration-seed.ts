import { Prisma } from "../../generated/prisma/client.js";
import { encryptIntegrationCredentials } from "./credentials.js";
import type { NormalizedExternalLead } from "./schemas.js";

export type IntegrationSeedInput = {
  organizationId: string;
  platform: NormalizedExternalLead["platform"];
  externalAccountId: string;
  defaultOwnerId: string;
  defaultAssignedToId?: string;
  defaultBranchId?: string;
  secret?: string;
  accessToken?: string;
};

type SeedField = keyof IntegrationSeedInput;

const cliOptions: Record<string, SeedField> = {
  organizationId: "organizationId",
  platform: "platform",
  externalAccountId: "externalAccountId",
  defaultOwnerId: "defaultOwnerId",
  defaultAssignedToId: "defaultAssignedToId",
  defaultBranchId: "defaultBranchId",
  secret: "secret",
  accessToken: "accessToken",
};

const envOptions: Record<SeedField, string> = {
  organizationId: "SEED_INTEGRATION_ORGANIZATION_ID",
  platform: "SEED_INTEGRATION_PLATFORM",
  externalAccountId: "SEED_INTEGRATION_EXTERNAL_ACCOUNT_ID",
  defaultOwnerId: "SEED_INTEGRATION_DEFAULT_OWNER_ID",
  defaultAssignedToId: "SEED_INTEGRATION_DEFAULT_ASSIGNED_TO_ID",
  defaultBranchId: "SEED_INTEGRATION_DEFAULT_BRANCH_ID",
  secret: "SEED_INTEGRATION_SECRET",
  accessToken: "SEED_INTEGRATION_ACCESS_TOKEN",
};

export class IntegrationSeedError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "IntegrationSeedError";
  }
}

export const assertIntegrationSeedAllowed = (nodeEnvironment?: string) => {
  if (nodeEnvironment === "production")
    throw new IntegrationSeedError("INTEGRATION_SEED_DISABLED_IN_PRODUCTION");
};

export const parseIntegrationSeedInput = (
  args: string[],
  environment: NodeJS.ProcessEnv,
): IntegrationSeedInput => {
  const cliValues: Partial<Record<SeedField, string>> = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument?.startsWith("--"))
      throw new IntegrationSeedError("INVALID_ARGUMENTS");
    const separator = argument.indexOf("=");
    const optionName = argument.slice(2, separator < 0 ? undefined : separator);
    const field = cliOptions[optionName];
    if (!field || cliValues[field] !== undefined)
      throw new IntegrationSeedError("INVALID_ARGUMENTS");

    const value =
      separator >= 0 ? argument.slice(separator + 1) : args[index + 1];
    if (value === undefined || (separator < 0 && value.startsWith("--")))
      throw new IntegrationSeedError("INVALID_ARGUMENTS");
    cliValues[field] = value;
    if (separator < 0) index += 1;
  }

  const valueFor = (field: SeedField) =>
    cliValues[field] ?? environment[envOptions[field]];
  const required = (field: "organizationId" | "externalAccountId" | "defaultOwnerId") => {
    const value = valueFor(field)?.trim();
    if (!value) throw new IntegrationSeedError("MISSING_REQUIRED_INPUT");
    return value;
  };
  const optionalId = (field: "defaultAssignedToId" | "defaultBranchId") => {
    const value = valueFor(field)?.trim();
    return value || undefined;
  };
  const optionalCredential = (field: "secret" | "accessToken") => {
    const value = valueFor(field);
    if (value !== undefined && !value.trim())
      throw new IntegrationSeedError("INVALID_CREDENTIAL_INPUT");
    return value;
  };

  const platform = valueFor("platform")?.trim();
  if (platform !== "META" && platform !== "GOOGLE" && platform !== "WHATSAPP" && platform !== "WEBSITE")
    throw new IntegrationSeedError("INVALID_PLATFORM");

  return {
    organizationId: required("organizationId"),
    platform,
    externalAccountId: required("externalAccountId"),
    defaultOwnerId: required("defaultOwnerId"),
    ...(optionalId("defaultAssignedToId") !== undefined
      ? { defaultAssignedToId: optionalId("defaultAssignedToId") }
      : {}),
    ...(optionalId("defaultBranchId") !== undefined
      ? { defaultBranchId: optionalId("defaultBranchId") }
      : {}),
    ...(optionalCredential("secret") !== undefined
      ? { secret: optionalCredential("secret") }
      : {}),
    ...(optionalCredential("accessToken") !== undefined
      ? { accessToken: optionalCredential("accessToken") }
      : {}),
  };
};

type TenantTransactionRunner = typeof import("../../lib/prisma.js").tenantTransaction;
type SeedEncryptor = typeof encryptIntegrationCredentials;

const ACCOUNT_UNIQUE_INDEX = "IntegrationConnection_platform_externalAccountId_key";

const isAccountUniqueConflict = (
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError => {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  )
    return false;
  const target = error.meta?.target;
  if (target === ACCOUNT_UNIQUE_INDEX) return true;
  if (Array.isArray(target)) {
    if (target.length === 1 && target[0] === ACCOUNT_UNIQUE_INDEX) return true;
    return (
      target.length === 2 &&
      target.every((field) => typeof field === "string") &&
      ["platform", "externalAccountId"].every((field) =>
        target.includes(field),
      )
    );
  }
  return false;
};

export const seedIntegrationConnection = async (
  input: IntegrationSeedInput,
  runTenantTransaction: TenantTransactionRunner,
  encryptCredentials: SeedEncryptor = encryptIntegrationCredentials,
): Promise<"created" | "updated"> => {
  const encrypted = encryptCredentials({
    ...(input.secret !== undefined ? { secret: input.secret } : {}),
    ...(input.accessToken !== undefined
      ? { accessToken: input.accessToken }
      : {}),
  });
  const createData = {
    organizationId: input.organizationId,
    platform: input.platform,
    externalAccountId: input.externalAccountId,
    defaultOwnerId: input.defaultOwnerId,
    ...(input.defaultAssignedToId !== undefined
      ? { defaultAssignedToId: input.defaultAssignedToId }
      : {}),
    ...(input.defaultBranchId !== undefined
      ? { defaultBranchId: input.defaultBranchId }
      : {}),
    active: true,
    ...encrypted,
  };

  try {
    return await runTenantTransaction(input.organizationId, async (tx) => {
      const existing = await tx.integrationConnection.findUnique({
        where: {
          platform_externalAccountId: {
            platform: input.platform,
            externalAccountId: input.externalAccountId,
          },
        },
        select: { id: true, organizationId: true },
      });
      if (existing && existing.organizationId !== input.organizationId)
        throw new IntegrationSeedError("PROVIDER_ACCOUNT_ALREADY_CONNECTED");

      if (existing) {
        await tx.integrationConnection.update({
          where: {
            id_organizationId: {
              id: existing.id,
              organizationId: input.organizationId,
            },
          },
          data: {
            defaultOwnerId: input.defaultOwnerId,
            ...(input.defaultAssignedToId !== undefined
              ? { defaultAssignedToId: input.defaultAssignedToId }
              : {}),
            ...(input.defaultBranchId !== undefined
              ? { defaultBranchId: input.defaultBranchId }
              : {}),
            active: true,
            ...encrypted,
          },
        });
        return "updated";
      }

      await tx.integrationConnection.create({ data: createData });
      return "created";
    });
  } catch (error) {
    if (isAccountUniqueConflict(error))
      throw new IntegrationSeedError("PROVIDER_ACCOUNT_ALREADY_CONNECTED");
    throw error;
  }
};


import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import {
  applyOrganizationScope,
  RELATION_SCOPED_MODELS,
  TENANT_SCOPED_MODELS,
} from "./tenant-scope.js";
import type { QueryArgs } from "./tenant-scope.js";
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
export const prisma = new PrismaClient({ adapter });
export const listActiveOrganizationIds = async () => {
  const organizations = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM public.crm_active_organization_ids()
  `;
  return organizations.map(({ id }) => id);
};
export const assertRlsSafeDatabaseRole = async (): Promise<void> => {
  const [role] = await prisma.$queryRaw<
    Array<{
      rolsuper: boolean;
      rolbypassrls: boolean;
      ownsUnforcedRlsTable: boolean;
    }>
  >`
    SELECT r.rolsuper, r.rolbypassrls,
      EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
          AND c.relrowsecurity AND NOT c.relforcerowsecurity
          AND pg_get_userbyid(c.relowner) = current_user
      ) AS "ownsUnforcedRlsTable"
    FROM pg_roles r WHERE r.rolname = current_user
  `;
  if (!role || role.rolsuper || role.rolbypassrls || role.ownsUnforcedRlsTable)
    throw new Error("DATABASE_ROLE_BYPASSES_ROW_LEVEL_SECURITY");
};
type TenantContext = { organizationId: string };
const context = new AsyncLocalStorage<TenantContext>();
export const runWithTenant = <T>(organizationId: string, fn: () => T): T =>
  context.run({ organizationId }, fn);
export const currentOrganizationId = (): string | undefined =>
  context.getStore()?.organizationId;
const scoped = prisma.$extends({
  name: "organization-scope",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (
          !model ||
          (!TENANT_SCOPED_MODELS.has(model) &&
            !RELATION_SCOPED_MODELS.has(model))
        )
          return query(args);
        const organizationId = currentOrganizationId();
        if (!organizationId)
          throw new Error(
            `Tenant query on ${model} without organization context`,
          );
        const scopedArgs = applyOrganizationScope(
          operation,
          { ...(args as QueryArgs), __model: model },
          organizationId,
        );
        const [, result] = await prisma.$transaction([
          prisma.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`,
          query(scopedArgs),
        ]);
        return result;
      },
    },
  },
});
export const tenantPrisma = scoped;
export const tenantTransaction = async <T>(
  organizationId: string,
  fn: (tx: PrismaClient) => Promise<T>,
) =>
  runWithTenant(organizationId, () =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
      return fn(tx as PrismaClient);
    }),
  );

export type PlatformAuditContext = {
  platformAdminId: string;
  sessionId: string;
  action: string;
  targetOrganizationId?: string;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
};

export type PlatformAuditMetadataResolver<T> = (result: T) => Record<string, unknown>;

export const platformTransaction = async <T>(
  audit: PlatformAuditContext,
  fn: (tx: PrismaClient) => Promise<T>,
  auditTarget?: (result: T) => string | undefined,
  auditMetadata?: PlatformAuditMetadataResolver<T>,
): Promise<T> => {
  const run = async (outcome: "SUCCEEDED" | "FAILED", targetOrganizationId?: string) =>
    prisma.$transaction(async (tx) => {
      const session = await tx.platformSession.findFirst({
        where: {
          familyId: audit.sessionId,
          platformAdminId: audit.platformAdminId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          platformAdmin: { status: "ACTIVE" },
        },
        select: { id: true },
      });
      if (!session) throw new Error("PLATFORM_SESSION_EXPIRED");

      await tx.$executeRaw`
        SELECT
          set_config('app.platform_admin', 'true', true),
          set_config('app.platform_admin_id', ${audit.platformAdminId}, true),
          set_config('app.platform_session_id', ${audit.sessionId}, true)
      `;
      const result = outcome === "SUCCEEDED" ? await fn(tx as PrismaClient) : undefined;
      await tx.platformAuditLog.create({
        data: {
          platformAdminId: audit.platformAdminId,
          action: audit.action,
          targetOrganizationId,
          ipAddress: audit.ipAddress,
          userAgent: audit.userAgent,
          metadata: { ...audit.metadata, outcome } as never,
        },
      });
      return result;
    });

  try {
    return await prisma.$transaction(async (tx) => {
      const session = await tx.platformSession.findFirst({
        where: {
          familyId: audit.sessionId,
          platformAdminId: audit.platformAdminId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          platformAdmin: { status: "ACTIVE" },
        },
        select: { id: true },
      });
      if (!session) throw new Error("PLATFORM_SESSION_EXPIRED");
      await tx.$executeRaw`
        SELECT
          set_config('app.platform_admin', 'true', true),
          set_config('app.platform_admin_id', ${audit.platformAdminId}, true),
          set_config('app.platform_session_id', ${audit.sessionId}, true)
      `;
      const result = await fn(tx as PrismaClient);
      await tx.platformAuditLog.create({
        data: {
          platformAdminId: audit.platformAdminId,
          action: audit.action,
          targetOrganizationId: auditTarget?.(result) ?? audit.targetOrganizationId,
          ipAddress: audit.ipAddress,
          userAgent: audit.userAgent,
          metadata: { ...audit.metadata, ...auditMetadata?.(result), outcome: "SUCCEEDED" } as never,
        },
      });
      return result;
    });
  } catch (error) {
    try {
      await run("FAILED", audit.targetOrganizationId);
    } catch {
      // Preserve the original operation error if the failure audit cannot be stored.
    }
    throw error;
  }
};

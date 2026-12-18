import type { PrismaClient } from "../../generated/prisma/client.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import {
  countRowsWithDifferentLookupCategory,
  parseLookupFieldKey,
} from "./field-binding.js";

export const fieldBindingSelect = {
  fieldKey: true,
  category: true,
  createdAt: true,
  updatedAt: true,
} as const;

type AuditContext = {
  actorUserId: string;
  ipAddress?: string;
  userAgent?: string;
};

type FieldBindingClient = Pick<
  PrismaClient,
  "fieldBinding" | "auditLog"
> & { $queryRaw: PrismaClient["$queryRaw"] };

export type FieldBindingResult = {
  binding: {
    fieldKey: string;
    category: string;
    createdAt: Date;
    updatedAt: Date;
  };
  categoryChanged: boolean;
  mismatchedCount: number;
};

const writeAudit = (
  tx: FieldBindingClient,
  organizationId: string,
  context: AuditContext,
  action: string,
  recordId: string,
  metadata: Record<string, string>,
) =>
  tx.auditLog.create({
    data: {
      organizationId,
      actorUserId: context.actorUserId,
      action,
      recordType: "FieldBinding",
      recordId,
      metadata: metadata as never,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    },
  });

export const listFieldBindings = (organizationId: string) =>
  tenantPrisma.fieldBinding.findMany({
    where: { organizationId },
    select: fieldBindingSelect,
    orderBy: { fieldKey: "asc" },
  });

export const upsertFieldBindingInTx = async (
  tx: FieldBindingClient,
  organizationId: string,
  fieldKey: unknown,
  category: string,
  context: AuditContext,
): Promise<FieldBindingResult> => {
  const key = parseLookupFieldKey(fieldKey);
  const where = {
    organizationId_fieldKey: { organizationId, fieldKey: key },
  } as const;
  const existing = await tx.fieldBinding.findUnique({
    where,
    select: fieldBindingSelect,
  });
  const binding = await tx.fieldBinding.upsert({
    where,
    create: { organizationId, fieldKey: key, category },
    update: { category },
    select: fieldBindingSelect,
  });
  const categoryChanged = Boolean(existing && existing.category !== category);
  const mismatchedCount = categoryChanged
    ? await countRowsWithDifferentLookupCategory(
        tx,
        organizationId,
        key,
        category,
      )
    : 0;
  await writeAudit(
    tx,
    organizationId,
    context,
    existing ? "field_binding.updated" : "field_binding.created",
    binding.fieldKey,
    { fieldKey: binding.fieldKey, category: binding.category },
  );
  return { binding, categoryChanged, mismatchedCount };
};

export const upsertFieldBinding = (
  organizationId: string,
  fieldKey: unknown,
  category: string,
  context: AuditContext,
) =>
  tenantTransaction(organizationId, (tx) =>
    upsertFieldBindingInTx(tx, organizationId, fieldKey, category, context),
  );

export const deleteFieldBindingInTx = async (
  tx: FieldBindingClient,
  organizationId: string,
  fieldKey: unknown,
  context: AuditContext,
) => {
  const key = parseLookupFieldKey(fieldKey);
  const where = {
    organizationId_fieldKey: { organizationId, fieldKey: key },
  } as const;
  const existing = await tx.fieldBinding.findUnique({
    where,
    select: fieldBindingSelect,
  });
  if (!existing) return null;
  await tx.fieldBinding.delete({ where });
  await writeAudit(
    tx,
    organizationId,
    context,
    "field_binding.deleted",
    key,
    { fieldKey: key, category: existing.category },
  );
  return existing;
};

export const deleteFieldBinding = (
  organizationId: string,
  fieldKey: unknown,
  context: AuditContext,
) =>
  tenantTransaction(organizationId, (tx) =>
    deleteFieldBindingInTx(tx, organizationId, fieldKey, context),
  );

import { DROPDOWN_KEYS, DROPDOWN_ONLY_CATEGORIES, dropdownDefinition, lookupCategorySchema } from "@crm/shared";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";

export { lookupCategorySchema } from "@crm/shared";

// Free-text category slug: no hardcoded list. Admin creates categories.

const lookupFields = {
  category: lookupCategorySchema,
  code: z.string().trim().min(1).max(100),
  label: z.string().trim().min(1).max(200),
  sortOrder: z.number().int().min(0).max(1_000_000).optional(),
};
export const lookupCreateSchema = z.object(lookupFields).strict();
export const lookupUpdateSchema = z
  .object({
    code: lookupFields.code.optional(),
    label: lookupFields.label.optional(),
    sortOrder: lookupFields.sortOrder,
  })
  .strict()
  .refine(
    (value) => Object.keys(value).length > 0,
    "Provide at least one field to update.",
  );
export const lookupListQuerySchema = z
  .object({
    category: lookupCategorySchema.optional(),
    includeInactive: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
  })
  .strict();

export type LookupCreate = z.infer<typeof lookupCreateSchema>;
export type LookupUpdate = z.infer<typeof lookupUpdateSchema>;
export type LookupListQuery = z.infer<typeof lookupListQuerySchema>;

export const lookupSelect = {
  id: true,
  category: true,
  code: true,
  label: true,
  sortOrder: true,
  isActive: true,
  systemKey: true,
  createdAt: true,
  updatedAt: true,
} as const;

// The lead and payment options are managed only through the dropdowns API.
const outsideDropdownsOnly = { notIn: [...DROPDOWN_ONLY_CATEGORIES] };
const dropdownOf = (category: string) =>
  DROPDOWN_KEYS.map(dropdownDefinition).find((definition) => definition.category === category);

export const listLookupValues = (
  organizationId: string,
  filters: LookupListQuery,
) =>
  tenantPrisma.lookupValue.findMany({
    where: {
      organizationId,
      category: { ...outsideDropdownsOnly, ...(filters.category ? { equals: filters.category } : {}) },
      ...(filters.includeInactive ? {} : { isActive: true }),
    },
    select: lookupSelect,
    orderBy: [
      { category: "asc" },
      { sortOrder: "asc" },
      { label: "asc" },
      { id: "asc" },
    ],
  });

type AuditContext = {
  actorUserId: string;
  ipAddress?: string;
  userAgent?: string;
};
const writeLookupAudit = (
  tx: PrismaClient,
  organizationId: string,
  context: AuditContext,
  action: string,
  recordId: string,
  metadata?: Record<string, string>,
) =>
  tx.auditLog.create({
    data: {
      organizationId,
      actorUserId: context.actorUserId,
      action,
      recordType: "LookupValue",
      recordId,
      metadata: metadata as never,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    },
  });

export const createLookupValue = (
  organizationId: string,
  input: LookupCreate,
  context: AuditContext,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const value = await tx.lookupValue.create({
      data: { ...input, organizationId },
      select: lookupSelect,
    });
    await writeLookupAudit(
      tx,
      organizationId,
      context,
      "lookup.created",
      value.id,
      { category: value.category, code: value.code },
    );
    return value;
  });

export const updateLookupValue = (
  organizationId: string,
  id: string,
  input: LookupUpdate,
  context: AuditContext,
  isInternal = false,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const current = await tx.lookupValue.findFirst({
      where: { id, organizationId, category: outsideDropdownsOnly },
      select: { category: true, code: true },
    });
    if (!current) return null;
    if (isInternal && input.code !== undefined && input.code !== current.code && dropdownOf(current.category))
      throw new ApiError(409, "CODE_LOCKED", "The CRM uses the code of this option, so it cannot be changed. You can change its name and its order.");
    const value = await tx.lookupValue.update({
      where: { id, organizationId },
      data: input,
      select: lookupSelect,
    });
    await writeLookupAudit(tx, organizationId, context, "lookup.updated", id, {
      fields: Object.keys(input).sort().join(","),
    });
    return value;
  });

export const deactivateLookupValue = (
  organizationId: string,
  id: string,
  context: AuditContext,
  isInternal = false,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const current = await tx.lookupValue.findFirst({
      where: { id, organizationId, category: outsideDropdownsOnly },
      select: lookupSelect,
    });
    if (!current) return null;
    if (!current.isActive) return current;
    const dropdown = dropdownOf(current.category);
    if (isInternal && dropdown && Object.hasOwn(dropdown.options, current.code) && !dropdown.optional.includes(current.code))
      throw new ApiError(409, "SYSTEM_OPTION", `"${current.label}" is needed by the CRM, so it cannot be switched off. You can change its name and its order.`);
    const value = await tx.lookupValue.update({
      where: { id, organizationId },
      data: { isActive: false },
      select: lookupSelect,
    });
    await writeLookupAudit(
      tx,
      organizationId,
      context,
      "lookup.deactivated",
      id,
      { category: value.category, code: value.code },
    );
    return value;
  });
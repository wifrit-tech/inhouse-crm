import {
  LOOKUP_FIELD_BINDINGS,
  lookupFieldKeySchema,
  type LookupFieldKey,
} from "@crm/shared";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";

type LookupClient = Pick<PrismaClient, "fieldBinding" | "lookupValue">;
type RawClient = Pick<PrismaClient, "$queryRaw">;

export type LookupFieldValueChange = {
  fieldKey: unknown;
  value?: string | null;
  currentValue?: string | null;
  present?: boolean;
};

export const parseLookupFieldKey = (value: unknown): LookupFieldKey => {
  const parsed = lookupFieldKeySchema.safeParse(value);
  if (!parsed.success)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Please provide a valid lookup field key.",
      parsed.error.issues.map((issue) => ({
        field: "fieldKey",
        message: issue.message,
      })),
    );
  return parsed.data;
};

const normalizeValue = (value: string | null | undefined) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

/**
 * Validate a submitted value by opaque ID, tenant, bound category, and active
 * state only. Labels and codes are never compared.
 */
export const assertBoundLookupValueId = async (
  client: LookupClient,
  organizationId: string,
  category: string,
  value: string | null | undefined,
) => {
  const lookupValueId = normalizeValue(value);
  if (lookupValueId === null) return;
  if (lookupValueId.length > 128)
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "The selected lookup value is invalid.",
    );
  const match = await client.lookupValue.findFirst({
    where: { id: lookupValueId, organizationId, category, isActive: true },
    select: { id: true },
  });
  if (!match)
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "The selected lookup value is not active for this field.",
    );
};

/**
 * Resolve the field's binding before validating a submitted value.
 * Omitted or unchanged values must not be validated, even when the stored
 * lookup value is inactive.
 */
export const assertLookupFieldValue = async (
  client: LookupClient,
  organizationId: string,
  change: LookupFieldValueChange,
) => {
  const fieldKey = parseLookupFieldKey(change.fieldKey);
  const present = change.present ?? change.value !== undefined;
  const submitted = present ? normalizeValue(change.value) : null;
  const current = normalizeValue(change.currentValue);
  const binding = await client.fieldBinding.findUnique({
    where: {
      organizationId_fieldKey: { organizationId, fieldKey },
    },
    select: { category: true },
  });

  if (!binding) {
    if (present && submitted !== null)
      throw new ApiError(
        422,
        "UNBOUND_LOOKUP_FIELD",
        "Bind this field to a lookup category before setting a lookup value.",
      );
    return;
  }

  if (!present || submitted === current) return;
  await assertBoundLookupValueId(
    client,
    organizationId,
    binding.category,
    submitted,
  );
};

const quoteIdentifier = (value: string) =>
  `"${value.replaceAll('"', '""')}"`;

/**
 * Count rows in a bound field's table whose stored lookup ID belongs to a
 * different category. Tables or columns that are not present are skipped.
 */
export const countRowsWithDifferentLookupCategory = async (
  tx: RawClient,
  organizationId: string,
  fieldKey: LookupFieldKey | unknown,
  category: string,
) => {
  const key = parseLookupFieldKey(fieldKey);
  const definition = LOOKUP_FIELD_BINDINGS[key];
  const schema = await tx.$queryRaw<
    Array<{ tableExists: boolean; columnExists: boolean }>
  >(Prisma.sql`
    SELECT
      EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ${definition.table}
      ) AS "tableExists",
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = ${definition.table}
          AND column_name = ${definition.column}
      ) AS "columnExists"
  `);
  if (!schema[0]?.tableExists || !schema[0]?.columnExists) return 0;

  const table = Prisma.raw(quoteIdentifier(definition.table));
  const column = Prisma.raw(quoteIdentifier(definition.column));
  const rows = await tx.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    SELECT COUNT(*)::int AS count
    FROM public.${table} AS record
    WHERE record."organizationId" = ${organizationId}
      AND record.${column} IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public."LookupValue" AS lookup
        WHERE lookup."organizationId" = ${organizationId}
          AND lookup."id" = record.${column}
          AND lookup."category" <> ${category}
      )
  `);
  return Number(rows[0]?.count ?? 0);
};

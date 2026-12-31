import { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import type { ConsultancyUser } from "./access.js";

const optionalText = z
  .string()
  .trim()
  .max(120)
  .transform((value) => value || null);
const fields = {
  name: z.string().trim().min(1).max(120),
  bankAccount: optionalText,
  company: optionalText,
};
export const newLedgerSchema = z
  .object({
    ...fields,
    bankAccount: optionalText.optional(),
    company: optionalText.optional(),
  })
  .strict();
export const ledgerChangeSchema = z
  .object({ ...fields, isActive: z.boolean() })
  .partial()
  .strict()
  .refine((change) => Object.keys(change).length > 0);

const select = {
  id: true,
  name: true,
  bankAccount: true,
  company: true,
  isActive: true,
} as const;
const orderBy = [
  { name: "asc" },
  { bankAccount: "asc" },
  { id: "asc" },
] as const;

/** The database keeps name and bank account unique together, ignoring capitals and outer spaces. */
const refuseDuplicate = (error: unknown): never => {
  if ((error as { code?: string }).code === "P2002")
    throw new ApiError(
      409,
      "LEDGER_EXISTS",
      "A ledger with this name and bank account already exists. If it is not active, activate it instead.",
    );
  throw error;
};

/** Every ledger, for Manage Ledgers. */
export const listLedgers = ({ organizationId }: ConsultancyUser) =>
  tenantTransaction(organizationId, async (tx) => {
    const rows = await tx.consultancyLedger.findMany({
      where: { organizationId },
      orderBy: [{ isActive: "desc" }, ...orderBy],
      select: { ...select, _count: { select: { entries: true } } },
    });
    return rows.map(({ _count, ...ledger }) => ({
      ...ledger,
      paymentCount: _count.entries,
    }));
  });

/** Only these can receive a new payment. */
export const activeLedgers = (
  tx: Parameters<Parameters<typeof tenantTransaction>[1]>[0],
  organizationId: string,
) =>
  tx.consultancyLedger.findMany({
    where: { organizationId, isActive: true },
    orderBy: [...orderBy],
    select: { id: true, name: true, bankAccount: true, company: true },
  });

export const addLedger = (
  user: ConsultancyUser,
  input: z.infer<typeof newLedgerSchema>,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    const ledger = await tx.consultancyLedger.create({
      data: { ...input, organizationId },
      select,
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: userId,
        action: "consultancy.ledger_added",
        recordType: "ConsultancyLedger",
        recordId: ledger.id,
        metadata: { name: ledger.name },
      },
    });
    return ledger;
  }).catch(refuseDuplicate);

/** Ledgers are never deleted, because old payments point to them. A deactivated one only stops taking new payments. */
export const changeLedger = (
  user: ConsultancyUser,
  ledgerId: string,
  change: z.infer<typeof ledgerChangeSchema>,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    const before = await tx.consultancyLedger.findFirst({
      where: { id: ledgerId, organizationId },
      select,
    });
    if (!before)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "This ledger was not found. Refresh the list and try again.",
      );
    const changed = (Object.keys(change) as Array<keyof typeof change>).filter(
      (key) => change[key] !== before[key],
    );
    if (!changed.length) return before;
    const ledger = await tx.consultancyLedger.update({
      where: { id: ledgerId, organizationId },
      data: change,
      select,
    });
    const switched = changed.includes("isActive");
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: userId,
        action: switched
          ? ledger.isActive
            ? "consultancy.ledger_activated"
            : "consultancy.ledger_deactivated"
          : "consultancy.ledger_changed",
        recordType: "ConsultancyLedger",
        recordId: ledgerId,
        // Which fields changed, not the account number itself.
        metadata: { name: ledger.name, changed },
      },
    });
    return ledger;
  }).catch(refuseDuplicate);

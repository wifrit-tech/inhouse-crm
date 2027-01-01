import { randomUUID } from "node:crypto";
import { DROPDOWN_KEYS, dropdownDefinition, type DropdownDefinition, type DropdownKey } from "@crm/shared";
import { z } from "zod";
import type { LeadSourceKind } from "../../generated/prisma/enums.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { ADDED_CODE_PREFIX } from "./options.js";

type Tx = Prisma.TransactionClient;
export type DropdownActor = { organizationId: string; userId: string; ipAddress?: string; userAgent?: string };
/** One option, from LookupValue or, for Lead Source, from LeadSource. `code` is its permanent key. */
type Option = { id: string; code: string; label: string; sortOrder: number; isActive: boolean; worksLike: string | null };

const label = z
  .string("Enter a name.")
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .pipe(z.string().min(1, "Enter a name.").max(100, "The name can have up to 100 characters.").regex(/[\p{L}\p{N}]/u, "The name needs at least one letter or number."));
const id = z.string().min(1).max(128);
export const dropdownKeySchema = z.enum(DROPDOWN_KEYS as [DropdownKey, ...DropdownKey[]]);
export const addOptionSchema = z.object({ label, worksLike: z.string().max(100).optional() }).strict();
export const renameOptionSchema = z.object({ label }).strict();
export const optionStatusSchema = z.object({ isActive: z.boolean() }).strict();
export const reorderSchema = z
  .object({ optionIds: z.array(id).min(1).max(1000).refine((ids) => new Set(ids).size === ids.length, "Each option can be in the list only once.") })
  .strict();

const isBuiltIn = ({ options }: DropdownDefinition, code: string) => Object.hasOwn(options, code);
const isSystem = (definition: DropdownDefinition, code: string) => isBuiltIn(definition, code) && !definition.optional.includes(code);
/** "Meta Ads", "meta-ads" and "META_ADS" are the same name. CSV import finds a source by its code or its name. */
const comparable = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
const byOrder = (a: Option, b: Option) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label) || a.id.localeCompare(b.id);

const lookupOption = { id: true, code: true, label: true, sortOrder: true, isActive: true, worksLike: true } as const;
const sourceOption = { id: true, code: true, name: true, sortOrder: true, isActive: true, worksLike: true } as const;
const fromSource = ({ name, ...source }: Omit<Option, "label"> & { name: string }): Option => ({ ...source, label: name });

/** Reads and writes one dropdown, whichever table holds it. */
const storeOf = (tx: Tx, organizationId: string, category: string | null) =>
  category === null
    ? {
        table: "LeadSource",
        list: async () => (await tx.leadSource.findMany({ where: { organizationId }, select: sourceOption })).map(fromSource),
        create: ({ label: name, worksLike, ...data }: Omit<Option, "id">) =>
          tx.leadSource.create({ data: { ...data, name, worksLike: worksLike as LeadSourceKind | null, organizationId }, select: { id: true } }),
        update: ({ label: name, ...data }: Partial<Pick<Option, "label" | "sortOrder" | "isActive">>, optionId: string) =>
          tx.leadSource.update({ where: { id: optionId, organizationId }, data: { ...data, name }, select: { id: true } }),
        remove: (optionId: string) => tx.leadSource.delete({ where: { id: optionId, organizationId }, select: { id: true } }),
      }
    : {
        table: "LookupValue",
        list: () => tx.lookupValue.findMany({ where: { organizationId, category }, select: lookupOption }),
        create: (data: Omit<Option, "id">) => tx.lookupValue.create({ data: { ...data, organizationId, category }, select: { id: true } }),
        update: (data: Partial<Pick<Option, "label" | "sortOrder" | "isActive">>, optionId: string) =>
          tx.lookupValue.update({ where: { id: optionId, organizationId }, data, select: { id: true } }),
        remove: (optionId: string) => tx.lookupValue.delete({ where: { id: optionId, organizationId }, select: { id: true } }),
      };

const present = (key: DropdownKey, options: Option[]) => {
  const definition = dropdownDefinition(key);
  return {
    key,
    label: definition.label,
    canAdd: definition.canAdd,
    needsWorksLike: definition.needsWorksLike,
    options: [...options].sort(byOrder).map((option) => ({
      ...option,
      isBuiltIn: isBuiltIn(definition, option.code),
      isSystem: isSystem(definition, option.code),
      isAutomatic: definition.automatic.includes(option.code),
    })),
  };
};

export const listDropdowns = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const lists = [];
    for (const key of DROPDOWN_KEYS) lists.push(present(key, await storeOf(tx, organizationId, dropdownDefinition(key).category).list()));
    return lists;
  });

type Change = {
  tx: Tx;
  definition: DropdownDefinition;
  store: ReturnType<typeof storeOf>;
  options: Option[];
  audit: (action: string, option: Pick<Option, "code"> | null, optionId: string, oldValue: unknown, newValue: unknown) => Promise<unknown>;
};

/** Changes of one dropdown wait for each other, so two people cannot save the same name or mix up the order. */
const changeDropdown = (actor: DropdownActor, key: DropdownKey, run: (change: Change) => Promise<void>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor, definition = dropdownDefinition(key), store = storeOf(tx, organizationId, definition.category);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`dropdown:${organizationId}:${key}`}, 0))`;
    await run({
      tx,
      definition,
      store,
      options: await store.list(),
      audit: (action, option, recordId, oldValue, newValue) =>
        tx.auditLog.create({
          data: {
            organizationId,
            actorUserId: actor.userId,
            action: `dropdown.${action}`,
            recordType: store.table,
            recordId,
            metadata: { dropdown: key, ...(option ? { code: option.code } : {}), oldValue, newValue } as Prisma.InputJsonObject,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
        }),
    });
    return present(key, await store.list());
  });

const findOption = (options: Option[], optionId: string) => {
  const option = options.find((item) => item.id === optionId);
  if (!option) throw new ApiError(404, "NOT_FOUND", "This option no longer exists. Refresh the page and try again.");
  return option;
};

/** The name of another option, also of one that is switched off, and its code. */
const assertFreeName = (options: Option[], name: string, exceptId?: string) => {
  const taken = options.find((option) => option.id !== exceptId && [option.label, option.code].some((text) => comparable(text) === comparable(name)));
  if (taken)
    throw new ApiError(409, "DUPLICATE_NAME", taken.isActive
      ? `"${taken.label}" is already in this list. Choose another name.`
      : `"${taken.label}" is already in this list, but it is switched off. Switch it on, or choose another name.`);
};

export const addOption = (actor: DropdownActor, key: DropdownKey, input: z.output<typeof addOptionSchema>) =>
  changeDropdown(actor, key, async ({ definition, store, options, audit }) => {
    if (!definition.canAdd) throw new ApiError(409, "FIXED_LIST", `Options cannot be added to ${definition.label}. You can rename and reorder them.`);
    if (definition.needsWorksLike && !input.worksLike)
      throw new ApiError(400, "VALIDATION_ERROR", "Choose the existing option that the new one works like.");
    if (!definition.needsWorksLike && input.worksLike)
      throw new ApiError(400, "VALIDATION_ERROR", `An option of ${definition.label} does not work like another one.`);
    if (input.worksLike && (!isBuiltIn(definition, input.worksLike) || definition.automatic.includes(input.worksLike)))
      throw new ApiError(400, "VALIDATION_ERROR", "Choose one of the built-in options that the new one works like.");
    assertFreeName(options, input.label);
    // A key that says nothing, so it stays right after a rename and is never mistaken for a built-in one.
    const option = {
      code: `${ADDED_CODE_PREFIX}${randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase()}`,
      label: input.label,
      sortOrder: Math.max(0, ...options.map(({ sortOrder }) => sortOrder)) + 1,
      isActive: true,
      worksLike: input.worksLike ?? null,
    };
    const { id: optionId } = await store.create(option);
    await audit("option_added", option, optionId, null, { label: option.label, worksLike: option.worksLike });
  });

export const renameOption = (actor: DropdownActor, key: DropdownKey, optionId: string, name: string) =>
  changeDropdown(actor, key, async ({ store, options, audit }) => {
    const option = findOption(options, optionId);
    if (option.label === name) return;
    assertFreeName(options, name, optionId);
    await store.update({ label: name }, optionId);
    await audit("option_renamed", option, optionId, { label: option.label }, { label: name });
  });

/** The list must name every option, so an option somebody just added is not moved by accident. */
export const reorderOptions = (actor: DropdownActor, key: DropdownKey, optionIds: string[]) =>
  changeDropdown(actor, key, async ({ store, options, audit }) => {
    if (optionIds.length !== options.length || options.some((option) => !optionIds.includes(option.id)))
      throw new ApiError(409, "LIST_CHANGED", "This list has changed. Refresh the page and set the order again.");
    const before = [...options].sort(byOrder);
    if (before.every((option, index) => option.id === optionIds[index])) return;
    for (const [index, optionId] of optionIds.entries())
      if (findOption(options, optionId).sortOrder !== index + 1) await store.update({ sortOrder: index + 1 }, optionId);
    await audit("options_reordered", null, key, before.map(({ label: name }) => name), optionIds.map((optionId) => findOption(options, optionId).label));
  });

export const setOptionActive = (actor: DropdownActor, key: DropdownKey, optionId: string, isActive: boolean) =>
  changeDropdown(actor, key, async ({ definition, store, options, audit }) => {
    const option = findOption(options, optionId);
    if (option.isActive === isActive) return;
    if (!isActive && isSystem(definition, option.code))
      throw new ApiError(409, "SYSTEM_OPTION", `"${option.label}" is needed by the CRM, so it cannot be switched off. You can rename or move it.`);
    await store.update({ isActive }, optionId);
    await audit(isActive ? "option_activated" : "option_deactivated", option, optionId, { isActive: option.isActive }, { isActive });
  });

const inUse = () => new ApiError(409, "OPTION_IN_USE", "This option is used, so it cannot be deleted. Switch it off instead: old records keep it, and nobody can choose it again.");

export const deleteOption = async (actor: DropdownActor, key: DropdownKey, optionId: string) => {
  try {
    return await changeDropdown(actor, key, async ({ tx, definition, store, options, audit }) => {
      const option = findOption(options, optionId);
      if (isBuiltIn(definition, option.code))
        throw new ApiError(409, "BUILT_IN_OPTION", isSystem(definition, option.code)
          ? `"${option.label}" is needed by the CRM, so it cannot be deleted. You can rename or move it.`
          : `"${option.label}" is a built-in option, so it cannot be deleted. You can switch it off.`);
      // The history of an application keeps codes as text, so no foreign key protects them.
      const isInHistory = await tx.collegeApplicationHistory.findFirst({
        where: { organizationId: actor.organizationId, OR: [{ previousValue: option.code }, { newValue: option.code }] },
        select: { id: true },
      });
      if (isInHistory || options.some(({ worksLike }) => worksLike === option.code)) throw inUse();
      await store.remove(optionId);
      await audit("option_deleted", option, optionId, { label: option.label, worksLike: option.worksLike }, null);
    });
  } catch (error) {
    // Every record points to its option with a foreign key that refuses the deletion.
    if ((error as { code?: string }).code === "P2003") throw inUse();
    throw error;
  }
};

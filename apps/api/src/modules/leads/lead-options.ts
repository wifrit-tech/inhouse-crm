import { DROPDOWNS, dropdownDefinition, LEAD_SOURCE_VALUES, type DropdownKey } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import type { LeadSourceKind } from "../../generated/prisma/enums.js";
import { tenantTransaction } from "../../lib/prisma.js";
import type { FormOption } from "../dropdowns/options.js";
import { readBuiltInFields } from "../custom-fields/built-in.js";
import { listActiveFields } from "../custom-fields/values.js";
import { LeadApiError } from "./http.js";

/**
 * A lead keeps the built-in status, purpose and source in its enum columns, and every rule, count and filter reads only
 * those. An option the workspace added is saved next to the built-in one it works like.
 */
const LISTS = {
  statuses: "lead-status", sources: "lead-source", purposes: "lead-purpose",
  followUpTypes: "follow-up-type", callResults: "call-result", responses: "lead-response",
} as const satisfies Record<string, DropdownKey>;
type ChosenKey = "lead-status" | "lead-source" | "lead-purpose";
type Row = { id: string; code: string; label: string; isActive: boolean; worksLike: string | null };

/** Older imported sources have their own code and count as Other. */
export const leadSourceKind = (code: string | undefined, worksLike?: LeadSourceKind | null): LeadSourceKind =>
  worksLike ?? LEAD_SOURCE_VALUES.find((value) => value === code) ?? "OTHER";
const isAddedSource = (code: string) => !Object.hasOwn(DROPDOWNS["lead-source"].options, code);

/** The relations that `viewLeadOptions` and `chooseLeadOption` need. */
export const leadOptionInclude = {
  statusOption: { select: { code: true, label: true } },
  purposeOption: { select: { code: true, label: true } },
  sourceRecord: { select: { code: true, name: true } },
} satisfies Prisma.LeadInclude;
type OptionName = { code: string; label: string };
type WithOptions = { statusOption?: OptionName | null; purposeOption?: OptionName | null; sourceRecord?: { code: string; name: string } | null };

/** The added options of a lead. A lead with only built-in options gets no extra field, and neither does another kind of workspace. */
export const viewLeadOptions = ({ statusOption, purposeOption, sourceRecord }: WithOptions, workspaceType: string | null) => workspaceType !== "INTERNAL" ? {} : ({
  ...(statusOption ? { statusOption } : {}),
  ...(purposeOption ? { purposeOption } : {}),
  ...(sourceRecord && isAddedSource(sourceRecord.code) ? { sourceOption: { code: sourceRecord.code, label: sourceRecord.name } } : {}),
});

/** The ID of the lead's source when it is one the workspace added. */
export const addedSourceId = (lead: { sourceId: string | null; sourceRecord?: { code: string } | null }, workspaceType: string | null) =>
  workspaceType === "INTERNAL" && lead.sourceRecord && isAddedSource(lead.sourceRecord.code) ? lead.sourceId : null;

const findOption = async (tx: Prisma.TransactionClient, organizationId: string, key: ChosenKey, code: string): Promise<Row | null> => {
  if (key !== "lead-source")
    return tx.lookupValue.findFirst({
      where: { organizationId, category: dropdownDefinition(key).category!, code },
      select: { id: true, code: true, label: true, isActive: true, worksLike: true },
    });
  const source = await tx.leadSource.findFirst({ where: { organizationId, code }, select: { id: true, code: true, name: true, isActive: true, worksLike: true } });
  return source && { ...source, label: source.name, worksLike: leadSourceKind(source.code, source.worksLike) };
};

const FIELDS: Record<ChosenKey, { field: string; name: string }> = {
  "lead-status": { field: "status", name: "status" },
  "lead-source": { field: "source", name: "source" },
  "lead-purpose": { field: "purpose", name: "purpose" },
};

/**
 * What to save beside the built-in value `rule`: the ID of the added option, null for the built-in option itself, or
 * undefined to leave the lead as it is. An option that is switched off is accepted only for a lead that already has it.
 */
export const chooseLeadOption = async (
  tx: Prisma.TransactionClient,
  actor: { organizationId: string; workspaceType: string | null },
  key: ChosenKey,
  chosen: { rule: string | undefined; option: string | null | undefined },
  current?: { rule: string | null; optionId: string | null },
): Promise<string | null | undefined> => {
  const { rule, option } = chosen, isInternal = actor.workspaceType === "INTERNAL";
  if (rule === undefined) return undefined;
  const refuse = () => {
    const { field, name } = FIELDS[key], message = `This ${name} can no longer be chosen. Refresh the page and choose another one.`;
    return new LeadApiError(400, "VALIDATION_ERROR", message, [{ field, message }]);
  };
  if (option) {
    const row = isInternal && !Object.hasOwn(dropdownDefinition(key).options, option) ? await findOption(tx, actor.organizationId, key, option) : null;
    const isCurrent = Boolean(row) && row!.id === current?.optionId;
    if (!row || (row.worksLike !== rule && !(isCurrent && current?.rule === rule)) || (!row.isActive && !isCurrent)) throw refuse();
    return row.id;
  }
  // Screens that do not know added options send only the built-in value.
  if (option === undefined && current?.rule === rule) return undefined;
  if (isInternal && (current?.rule !== rule || current.optionId) && (await findOption(tx, actor.organizationId, key, rule))?.isActive === false) throw refuse();
  return null;
};

/** The current names of the built-in sources, for records that keep only the built-in value. */
export const builtInSourceNames = async (tx: Prisma.TransactionClient, organizationId: string): Promise<Map<string, string>> =>
  new Map((await tx.leadSource.findMany({ where: { organizationId, code: { in: [...LEAD_SOURCE_VALUES] } }, select: { code: true, name: true } })).map(({ code, name }) => [code, name]));

/** The lead dropdowns in their order, also with the options that are switched off, so old leads keep their names, the extra fields of the form, and changes of its own fields. */
export const getLeadFormOptions = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const orderBy = [{ sortOrder: "asc" }, { id: "asc" }] as const;
    const categories = Object.values(LISTS).flatMap((key) => dropdownDefinition(key).category ?? []);
    const values = await tx.lookupValue.findMany({
      where: { organizationId, category: { in: categories } },
      orderBy: [...orderBy],
      select: { category: true, code: true, label: true, isActive: true, worksLike: true },
    });
    const sources = await tx.leadSource.findMany({ where: { organizationId }, orderBy: [...orderBy], select: { code: true, name: true, isActive: true, worksLike: true } });
    const view = (key: DropdownKey, rows: Array<Omit<Row, "id">>): Array<FormOption & { isAutomatic?: true }> =>
      rows.map(({ code, label, isActive, worksLike }) => ({
        code, label, isActive,
        ...(worksLike ? { worksLike } : {}),
        // Set by the application itself, so it has a name but cannot be chosen.
        ...(dropdownDefinition(key).automatic.includes(code) ? { isAutomatic: true as const } : {}),
      }));
    const customFields = await listActiveFields(tx, organizationId, "LEAD");
    const lists = Object.fromEntries(Object.entries(LISTS).map(([name, key]) => [name, view(key, key === "lead-source"
      ? sources.map((source) => ({ ...source, label: source.name, worksLike: isAddedSource(source.code) ? leadSourceKind(source.code, source.worksLike) : null }))
      : values.filter(({ category }) => category === dropdownDefinition(key).category))])) as Record<keyof typeof LISTS, Array<FormOption & { isAutomatic?: true }>>;
    return { ...lists, ...(customFields.length ? { customFields } : {}), ...(await readBuiltInFields(tx, organizationId, "LEAD")) };
  });

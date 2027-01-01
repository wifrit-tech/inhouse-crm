import { BUILT_IN_FIELDS, CUSTOM_FIELD_FORMS, type BuiltInField, type CustomFieldForm, type CustomFieldFormKey } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";

/**
 * The names, help texts and hiding of the CRM's own fields. Only the INTERNAL forms read them. Import, export, reports and
 * every other way to save a record keep the original names and values.
 */
type Tx = Prisma.TransactionClient;
const settingSelect = { fieldKey: true, label: true, nameKey: true, hint: true, hiddenAt: true } satisfies Prisma.BuiltInFieldSettingSelect;
export type BuiltInSetting = Prisma.BuiltInFieldSettingGetPayload<{ select: typeof settingSelect }>;

/** "Father's Name" and "fathers name" are the same name. */
export const comparable = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

export const listBuiltInSettings = (tx: Tx, organizationId: string, form: CustomFieldForm): Promise<BuiltInSetting[]> =>
  tx.builtInFieldSetting.findMany({ where: { organizationId, form }, select: settingSelect });

/** What a form needs to know, by field key. A form without any change gets nothing, so its data stays as before. */
export const readBuiltInFields = async (tx: Tx, organizationId: string, form: CustomFieldForm) => {
  const settings = await listBuiltInSettings(tx, organizationId, form);
  if (!settings.length) return {};
  return {
    builtInFields: Object.fromEntries(settings.map(({ fieldKey, label, hint, hiddenAt }) => [fieldKey, {
      ...(label ? { label } : {}),
      ...(hint ? { hint } : {}),
      ...(hiddenAt ? { isHidden: true as const } : {}),
    }])),
  };
};

/** The hidden fields of a form. What they hold must survive every save. */
export const hiddenBuiltInFields = async (tx: Tx, organizationId: string, form: CustomFieldForm): Promise<Set<string>> =>
  new Set((await tx.builtInFieldSetting.findMany({ where: { organizationId, form, hiddenAt: { not: null } }, select: { fieldKey: true } })).map(({ fieldKey }) => fieldKey));

export const findBuiltInField = (key: CustomFieldFormKey, fieldKey: string): BuiltInField => {
  const field = BUILT_IN_FIELDS[key].find((item) => item.key === fieldKey);
  if (!field) throw new ApiError(404, "NOT_FOUND", "This field does not exist.");
  return field;
};

const ownNames = ({ label, aliases = [] }: BuiltInField) => [label, ...aliases].map(comparable);
/** The CRM's field that has this name now or had it originally, if any. */
export const builtInNameOwner = (key: CustomFieldFormKey, settings: BuiltInSetting[], label: string, except?: BuiltInField): string | null => {
  const wanted = comparable(label);
  const renamed = settings.find(({ fieldKey, nameKey }) => fieldKey !== except?.key && nameKey === wanted);
  if (renamed) return renamed.label;
  if (except && ownNames(except).includes(wanted)) return null;
  const originals = [...CUSTOM_FIELD_FORMS[key].builtInNames, ...BUILT_IN_FIELDS[key].flatMap(({ label: name, aliases = [] }) => [name, ...aliases])];
  return originals.find((name) => comparable(name) === wanted) ?? null;
};

/** All of the CRM's own fields of a form, for the settings page. */
export const presentBuiltInFields = (key: CustomFieldFormKey, settings: BuiltInSetting[]) => {
  const settingOf = (fieldKey: string) => settings.find((item) => item.fieldKey === fieldKey);
  const nameOf = (fieldKey: string) => settingOf(fieldKey)?.label ?? findBuiltInField(key, fieldKey).label;
  const isHidden = (fieldKey: string) => Boolean(settingOf(fieldKey)?.hiddenAt);
  return BUILT_IN_FIELDS[key].map((field) => ({
    key: field.key,
    section: field.section ?? null,
    originalLabel: field.label,
    label: nameOf(field.key),
    hint: settingOf(field.key)?.hint ?? null,
    keepsHint: field.keepsHint ?? false,
    isHidden: isHidden(field.key),
    canRename: field.canRename,
    /** Why it cannot be hidden, or what hiding it changes. Exactly one is set. */
    neededFor: field.neededFor ?? null,
    hideEffect: field.hideEffect?.(nameOf, isHidden) ?? null,
  }));
};

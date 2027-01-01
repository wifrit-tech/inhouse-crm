import { randomUUID } from "node:crypto";
import {
  CUSTOM_FIELD_FORM_KEYS, CUSTOM_FIELD_FORMS, CUSTOM_FIELD_TYPES, MAX_CUSTOM_FIELD_OPTIONS, MAX_CUSTOM_FIELDS,
  type CustomFieldFormKey, type CustomFieldOption,
} from "@crm/shared";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { builtInNameOwner, comparable, findBuiltInField, listBuiltInSettings, presentBuiltInFields, type BuiltInSetting } from "./built-in.js";
import { lockFieldsForChange, optionsOf } from "./values.js";

type Tx = Prisma.TransactionClient;
export type FieldActor = { organizationId: string; userId: string; ipAddress?: string; userAgent?: string };

const name = z
  .string("Enter a name.")
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .pipe(z.string().min(1, "Enter a name.").max(100, "The name can have up to 100 characters.").regex(/[\p{L}\p{N}]/u, "The name needs at least one letter or number."));
const hint = z.string().trim().max(200, "The help text can have up to 200 characters.").nullable().transform((value) => value || null);
const id = z.string().min(1).max(64);
const options = z
  .array(z.object({ id: id.optional(), label: name, isActive: z.boolean().default(true) }).strict())
  .max(MAX_CUSTOM_FIELD_OPTIONS, `A dropdown can have up to ${MAX_CUSTOM_FIELD_OPTIONS} options.`);

export const formKeySchema = z.enum(CUSTOM_FIELD_FORM_KEYS as [CustomFieldFormKey, ...CustomFieldFormKey[]]);
export const addFieldSchema = z
  .object({ label: name, type: z.enum(CUSTOM_FIELD_TYPES, "Choose a type."), hint: hint.optional(), isRequired: z.boolean().default(false), options: options.optional() })
  .strict();
/** The type is not here on purpose: saved values could not follow a change. */
export const changeFieldSchema = z
  .object({
    label: name.optional(),
    hint: hint.optional(),
    isRequired: z.boolean().optional(),
    /** The whole list in its new order. An option that is left out is deleted. */
    options: options.optional(),
    /** The `version` the list was read with, so an option somebody just added is not deleted by accident. */
    version: z.string().max(40).optional(),
  })
  .strict()
  .refine(({ version: _version, ...change }) => Object.values(change).some((value) => value !== undefined), "Change at least one detail.");
/** For the CRM's own fields. Null puts the original name or help text back. */
export const changeBuiltInFieldSchema = z
  .object({ label: name.nullable().optional(), hint: hint.optional() })
  .strict()
  .refine((change) => Object.values(change).some((value) => value !== undefined), "Change at least one detail.");
export const fieldOrderSchema = z
  .object({ fieldIds: z.array(id).min(1).max(MAX_CUSTOM_FIELDS).refine((ids) => new Set(ids).size === ids.length, "Each field can be in the list only once.") })
  .strict();

const order = [{ sortOrder: "asc" }, { id: "asc" }] satisfies Prisma.CustomFieldOrderByWithRelationInput[];
const listFields = (tx: Tx, organizationId: string, key: CustomFieldFormKey) =>
  tx.customField.findMany({ where: { organizationId, form: CUSTOM_FIELD_FORMS[key].form }, orderBy: order });
type Field = Awaited<ReturnType<typeof listFields>>[number];

/** Saved leads or applications that can still be edited. A payment never changes, so a required field does not affect old ones. */
const countOpenRecords = async (tx: Tx, organizationId: string, key: CustomFieldFormKey) => {
  if (key === "consultancy-payment") return null;
  const lead = { organizationId, deletedAt: null }, application = { organizationId, withdrawnAt: null, student: { cancelledAt: null } };
  const filled = await tx.customFieldValue.groupBy({
    by: ["fieldId"],
    where: { organizationId, ...(key === "lead" ? { lead: { is: lead } } : { application: { is: application } }) },
    _count: { _all: true },
  });
  return {
    total: key === "lead" ? await tx.lead.count({ where: lead }) : await tx.collegeApplication.count({ where: application }),
    filled: new Map(filled.map(({ fieldId, _count }) => [fieldId, _count._all])),
  };
};

const presentForm = async (tx: Tx, organizationId: string, key: CustomFieldFormKey) => {
  const { form, label } = CUSTOM_FIELD_FORMS[key], fields = await listFields(tx, organizationId, key);
  const open = await countOpenRecords(tx, organizationId, key);
  const counts = fields.length
    ? await tx.customFieldValue.groupBy({ by: ["fieldId"], where: { organizationId, field: { is: { form } } }, _count: { _all: true } }) : [];
  const chosen = fields.some(({ type }) => type === "DROPDOWN")
    ? await tx.customFieldValue.groupBy({ by: ["fieldId", "value"], where: { organizationId, field: { is: { form, type: "DROPDOWN" } } } }) : [];
  return {
    key,
    label,
    maxFields: MAX_CUSTOM_FIELDS,
    /** Saved records on which a new field starts empty. Null for payments. */
    recordCount: open?.total ?? null,
    builtInFields: presentBuiltInFields(key, await listBuiltInSettings(tx, organizationId, form)),
    fields: fields.map((field) => ({
      id: field.id,
      label: field.label,
      type: field.type,
      hint: field.hint,
      isRequired: field.isRequired,
      isHidden: field.hiddenAt !== null,
      options: optionsOf(field.options).map((option) => ({ ...option, isUsed: chosen.some(({ fieldId, value }) => fieldId === field.id && value === option.id) })),
      valueCount: counts.find(({ fieldId }) => fieldId === field.id)?._count._all ?? 0,
      emptyCount: open && open.total - (open.filled.get(field.id) ?? 0),
      version: field.updatedAt.toISOString(),
    })),
  };
};

export const listCustomFieldForms = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const forms = [];
    for (const key of CUSTOM_FIELD_FORM_KEYS) forms.push(await presentForm(tx, organizationId, key));
    return forms;
  });

type Change = {
  tx: Tx;
  fields: Field[];
  active: Field[];
  builtIn: BuiltInSetting[];
  audit: (action: string, recordId: string, label: string | null, oldValue: unknown, newValue: unknown, recordType?: "CustomField" | "BuiltInField") => Promise<unknown>;
};
/** Changes of one form wait for each other and for running saves of that form. */
const changeForm = (actor: FieldActor, key: CustomFieldFormKey, run: (change: Change) => Promise<unknown>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor, { form } = CUSTOM_FIELD_FORMS[key];
    await lockFieldsForChange(tx, organizationId, form);
    const fields = await listFields(tx, organizationId, key);
    await run({
      tx,
      fields,
      active: fields.filter(({ hiddenAt }) => !hiddenAt),
      builtIn: await listBuiltInSettings(tx, organizationId, form),
      audit: (action, recordId, label, oldValue, newValue, recordType = "CustomField") =>
        tx.auditLog.create({
          data: {
            organizationId,
            actorUserId: actor.userId,
            action: `custom_field.${action}`,
            recordType,
            recordId,
            metadata: { form, ...(label ? { label } : {}), oldValue, newValue } as Prisma.InputJsonObject,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
        }),
    });
    return presentForm(tx, organizationId, key);
  });

const findField = (fields: Field[], fieldId: string) => {
  const field = fields.find((item) => item.id === fieldId);
  if (!field) throw new ApiError(404, "NOT_FOUND", "This field no longer exists. Refresh the page and try again.");
  return field;
};
const findShownField = (fields: Field[], fieldId: string) => {
  const field = findField(fields, fieldId);
  if (field.hiddenAt) throw new ApiError(409, "FIELD_HIDDEN", `"${field.label}" is deleted, and its old values are kept. Restore it first.`);
  return field;
};

/** `except` is the field that gets the name: the ID of an extra field, or one of the CRM's own. */
const assertFreeName = (key: CustomFieldFormKey, { fields, builtIn }: Pick<Change, "fields" | "builtIn">, label: string, except?: string | ReturnType<typeof findBuiltInField>) => {
  const owner = builtInNameOwner(key, builtIn, label, typeof except === "object" ? except : undefined);
  if (owner) throw new ApiError(409, "DUPLICATE_NAME", `"${owner}" is already a field of the CRM. Choose another name.`);
  const exceptId = typeof except === "string" ? except : undefined;
  const taken = fields.find((field) => field.id !== exceptId && field.nameKey === comparable(label));
  if (taken)
    throw new ApiError(409, "DUPLICATE_NAME", taken.hiddenAt
      ? `"${taken.label}" was deleted, but its old values are kept. Restore it, or choose another name.`
      : `"${taken.label}" is already in this form. Choose another name.`);
};
const assertRoom = (active: Field[]) => {
  if (active.length >= MAX_CUSTOM_FIELDS)
    throw new ApiError(409, "TOO_MANY_FIELDS", `This form already has ${MAX_CUSTOM_FIELDS} extra fields. Delete one first.`);
};

/** Short IDs, so they can never look like a card number in a payment. */
const newOptionId = () => `o${randomUUID().slice(0, 8)}`;
const buildOptions = (sent: z.output<typeof options>, current: CustomFieldOption[] = []): CustomFieldOption[] => {
  if (!sent.some(({ isActive }) => isActive)) throw new ApiError(400, "VALIDATION_ERROR", "A dropdown needs at least one option that can be chosen.");
  const names = new Set<string>(), ids = new Set<string>();
  return sent.map(({ id: optionId, label, isActive }) => {
    if (names.has(comparable(label))) throw new ApiError(409, "DUPLICATE_NAME", `The option "${label}" is in the list twice.`);
    names.add(comparable(label));
    if (optionId && (ids.has(optionId) || !current.some((option) => option.id === optionId)))
      throw new ApiError(409, "LIST_CHANGED", "The options have changed. Refresh the page and try again.");
    if (optionId) ids.add(optionId);
    return { id: optionId ?? newOptionId(), label, isActive };
  });
};
const noOptions = () => new ApiError(400, "VALIDATION_ERROR", "Only a dropdown has options.");
const nextPlace = (fields: Field[]) => Math.max(0, ...fields.map(({ sortOrder }) => sortOrder)) + 1;

export const addField = (actor: FieldActor, key: CustomFieldFormKey, input: z.output<typeof addFieldSchema>) =>
  changeForm(actor, key, async ({ tx, fields, active, builtIn, audit }) => {
    assertRoom(active);
    assertFreeName(key, { fields, builtIn }, input.label);
    if (input.type !== "DROPDOWN" && input.options) throw noOptions();
    const list = input.type === "DROPDOWN" ? buildOptions(input.options ?? []) : null;
    const details = { label: input.label, type: input.type, hint: input.hint ?? null, isRequired: input.isRequired };
    const field = await tx.customField.create({
      data: {
        ...details,
        organizationId: actor.organizationId,
        form: CUSTOM_FIELD_FORMS[key].form,
        nameKey: comparable(input.label),
        ...(list ? { options: list } : {}),
        sortOrder: nextPlace(fields),
      },
      select: { id: true },
    });
    await audit("added", field.id, input.label, null, { ...details, ...(list ? { options: list } : {}) });
  });

export const changeField = (actor: FieldActor, key: CustomFieldFormKey, fieldId: string, input: z.output<typeof changeFieldSchema>) =>
  changeForm(actor, key, async ({ tx, fields, builtIn, audit }) => {
    const field = findShownField(fields, fieldId), current = optionsOf(field.options);
    if (input.label !== undefined) assertFreeName(key, { fields, builtIn }, input.label, fieldId);
    let list: CustomFieldOption[] | undefined;
    if (input.options) {
      if (field.type !== "DROPDOWN") throw noOptions();
      if (input.version !== field.updatedAt.toISOString())
        throw new ApiError(409, "LIST_CHANGED", "Somebody else changed this field. Refresh the page and try again.");
      list = buildOptions(input.options, current);
      for (const removed of current.filter((option) => !list!.some((kept) => kept.id === option.id)))
        if (await tx.customFieldValue.findFirst({ where: { organizationId: actor.organizationId, fieldId, value: removed.id }, select: { id: true } }))
          throw new ApiError(409, "OPTION_IN_USE", `"${removed.label}" is used, so it cannot be deleted. Switch it off instead: old records keep it, and nobody can choose it again.`);
    }
    const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
    const note = (detail: string, from: unknown, to: unknown) => {
      if (to === undefined || JSON.stringify(from) === JSON.stringify(to)) return;
      before[detail] = from;
      after[detail] = to;
    };
    note("label", field.label, input.label);
    note("hint", field.hint, input.hint);
    note("isRequired", field.isRequired, input.isRequired);
    // JSON columns do not keep the order of the names inside an option.
    note("options", current.map(({ id: optionId, label, isActive }) => ({ id: optionId, label, isActive })), list);
    if (!Object.keys(after).length) return;
    await tx.customField.update({
      where: { id: fieldId, organizationId: actor.organizationId },
      data: { ...after, ...(input.label !== undefined ? { nameKey: comparable(input.label) } : {}) } as Prisma.CustomFieldUpdateInput,
      select: { id: true },
    });
    await audit("changed", fieldId, field.label, before, after);
  });

/** The list must name every shown field, so a field somebody just added is not moved by accident. */
export const reorderFields = (actor: FieldActor, key: CustomFieldFormKey, fieldIds: string[]) =>
  changeForm(actor, key, async ({ tx, active, audit }) => {
    if (fieldIds.length !== active.length || active.some(({ id: fieldId }) => !fieldIds.includes(fieldId)))
      throw new ApiError(409, "LIST_CHANGED", "The fields have changed. Refresh the page and set the order again.");
    if (active.every(({ id: fieldId }, index) => fieldId === fieldIds[index])) return;
    for (const [index, fieldId] of fieldIds.entries())
      if (findField(active, fieldId).sortOrder !== index + 1)
        await tx.customField.update({ where: { id: fieldId, organizationId: actor.organizationId }, data: { sortOrder: index + 1 }, select: { id: true } });
    await audit("reordered", key, null, active.map(({ label }) => label), fieldIds.map((fieldId) => findField(active, fieldId).label));
  });

/** A field without any saved value is removed for good. One with values is only hidden, and can be restored. */
export const deleteField = async (actor: FieldActor, key: CustomFieldFormKey, fieldId: string) => {
  let isHidden = false;
  const form = await changeForm(actor, key, async ({ tx, fields, audit }) => {
    const field = findShownField(fields, fieldId), where = { id: fieldId, organizationId: actor.organizationId };
    isHidden = Boolean(await tx.customFieldValue.findFirst({ where: { organizationId: actor.organizationId, fieldId }, select: { id: true } }));
    if (isHidden) await tx.customField.update({ where, data: { hiddenAt: new Date() }, select: { id: true } });
    else await tx.customField.delete({ where, select: { id: true } });
    const { label, type, hint: help, isRequired } = field;
    await audit(isHidden ? "hidden" : "deleted", fieldId, label, isHidden ? { isHidden: false } : { label, type, hint: help, isRequired, ...(type === "DROPDOWN" ? { options: optionsOf(field.options) } : {}) }, isHidden ? { isHidden: true } : null);
  });
  return { form, isHidden };
};

export const restoreField = (actor: FieldActor, key: CustomFieldFormKey, fieldId: string) =>
  changeForm(actor, key, async ({ tx, fields, active, audit }) => {
    const field = findField(fields, fieldId);
    if (!field.hiddenAt) return;
    assertRoom(active);
    await tx.customField.update({ where: { id: fieldId, organizationId: actor.organizationId }, data: { hiddenAt: null, sortOrder: nextPlace(fields) }, select: { id: true } });
    await audit("restored", fieldId, field.label, { isHidden: true }, { isHidden: false });
  });

type BuiltInState = Pick<BuiltInSetting, "label" | "hint" | "hiddenAt">;
/** A field that is as the CRM made it has no row. */
const saveBuiltInSetting = async (tx: Tx, organizationId: string, key: CustomFieldFormKey, fieldKey: string, { label, hint: help, hiddenAt }: BuiltInState) => {
  const where = { organizationId, form: CUSTOM_FIELD_FORMS[key].form, fieldKey };
  if (!label && !help && !hiddenAt) return tx.builtInFieldSetting.deleteMany({ where });
  const data = { label, nameKey: label && comparable(label), hint: help, hiddenAt };
  if (!(await tx.builtInFieldSetting.updateMany({ where, data })).count) await tx.builtInFieldSetting.create({ data: { ...where, ...data }, select: { id: true } });
};
const stateOf = (builtIn: BuiltInSetting[], fieldKey: string): BuiltInState => {
  const { label = null, hint: help = null, hiddenAt = null } = builtIn.find((item) => item.fieldKey === fieldKey) ?? {};
  return { label, hint: help, hiddenAt };
};

/** Changes the name or help text of one of the CRM's own fields. Columns, imports, exports and reports keep the original name. */
export const changeBuiltInField = (actor: FieldActor, key: CustomFieldFormKey, fieldKey: string, input: z.output<typeof changeBuiltInFieldSchema>) =>
  changeForm(actor, key, async ({ tx, fields, builtIn, audit }) => {
    const field = findBuiltInField(key, fieldKey), before = stateOf(builtIn, fieldKey);
    if (!field.canRename) throw new ApiError(409, "FIELD_FIXED", `"${field.label}" cannot be changed. ${field.neededFor}`);
    if (before.hiddenAt) throw new ApiError(409, "FIELD_HIDDEN", `"${before.label ?? field.label}" is hidden. Restore it first.`);
    if (input.label) assertFreeName(key, { fields, builtIn }, input.label, field);
    const after: BuiltInState = {
      ...before,
      // The original name is not a change.
      ...(input.label !== undefined ? { label: input.label === field.label ? null : input.label } : {}),
      ...(input.hint !== undefined ? { hint: input.hint } : {}),
    };
    if (after.label === before.label && after.hint === before.hint) return;
    await saveBuiltInSetting(tx, actor.organizationId, key, fieldKey, after);
    const view = ({ label, hint: help }: BuiltInState) => ({ label: label ?? field.label, hint: help });
    await audit("built_in_changed", fieldKey, field.label, view(before), view(after), "BuiltInField");
  });

/** Takes one of the CRM's own fields out of the form, or puts it back. What was saved in it is never touched. */
export const setBuiltInFieldHidden = (actor: FieldActor, key: CustomFieldFormKey, fieldKey: string, isHidden: boolean) =>
  changeForm(actor, key, async ({ tx, builtIn, audit }) => {
    const field = findBuiltInField(key, fieldKey), before = stateOf(builtIn, fieldKey);
    if (!field.hideEffect) throw new ApiError(409, "FIELD_NEEDED", `"${before.label ?? field.label}" cannot be hidden. ${field.neededFor}`);
    if (Boolean(before.hiddenAt) === isHidden) return;
    await saveBuiltInSetting(tx, actor.organizationId, key, fieldKey, { ...before, hiddenAt: isHidden ? new Date() : null });
    await audit(isHidden ? "built_in_hidden" : "built_in_restored", fieldKey, field.label, { isHidden: !isHidden }, { isHidden }, "BuiltInField");
  });

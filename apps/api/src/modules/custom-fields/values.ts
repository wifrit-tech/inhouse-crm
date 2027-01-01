import { readCustomFieldValue, type CustomFieldAnswers, type CustomFieldForm, type CustomFieldOption, type CustomFieldType } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";

/**
 * The extra fields of a lead, an application or a consultancy payment: what the forms show and what they save. Every
 * caller first checks that the user may open or change the record itself. Nothing here is ever given to a student.
 */
type Tx = Prisma.TransactionClient;
export type FieldDefinition = { id: string; label: string; type: CustomFieldType; hint: string | null; isRequired: boolean; options: CustomFieldOption[] };
export type FieldAnswer = FieldDefinition & { value: string | null };
export type ValueActor = { organizationId: string; userId: string; ipAddress?: string; userAgent?: string };
type FieldRecord =
  | { form: "LEAD"; leadId: string }
  | { form: "APPLICATION"; applicationId: string }
  | { form: "CONSULTANCY_PAYMENT"; entryId: string; studentId: string };

const definitionSelect = { id: true, label: true, type: true, hint: true, isRequired: true, options: true } satisfies Prisma.CustomFieldSelect;
type DefinitionRow = Prisma.CustomFieldGetPayload<{ select: typeof definitionSelect }>;
export const optionsOf = (options: Prisma.JsonValue): CustomFieldOption[] => (options ?? []) as CustomFieldOption[];
const toDefinition = (row: DefinitionRow): FieldDefinition => ({ ...row, options: optionsOf(row.options) });
const inOrder = [{ sortOrder: "asc" }, { id: "asc" }] satisfies Prisma.CustomFieldOrderByWithRelationInput[];

const lockName = (organizationId: string, form: CustomFieldForm) => `custom-fields:${organizationId}:${form}`;
/** A change of the fields waits until running saves of that form are finished, and the other way round. */
export const lockFieldsForChange = (tx: Tx, organizationId: string, form: CustomFieldForm) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockName(organizationId, form)}, 0))`;
const lockFieldsForSave = (tx: Tx, organizationId: string, form: CustomFieldForm) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${lockName(organizationId, form)}, 0))`;

/** The fields a form shows now. */
export const listActiveFields = async (tx: Tx, organizationId: string, form: CustomFieldForm): Promise<FieldDefinition[]> =>
  (await tx.customField.findMany({ where: { organizationId, form, hiddenAt: null }, orderBy: inOrder, select: definitionSelect })).map(toDefinition);

const recordWhere = (record: FieldRecord) =>
  record.form === "LEAD" ? { leadId: record.leadId } : record.form === "APPLICATION" ? { applicationId: record.applicationId } : { entryId: record.entryId };
const savedValues = async (tx: Tx, organizationId: string, record: FieldRecord): Promise<Map<string, string>> =>
  new Map((await tx.customFieldValue.findMany({ where: { organizationId, ...recordWhere(record) }, select: { fieldId: true, value: true } }))
    .map(({ fieldId, value }) => [fieldId, value]));

/** The shown fields of a lead or application with their values. Empty when the form has no extra field. */
export const readAnswers = async (tx: Tx, organizationId: string, record: FieldRecord): Promise<FieldAnswer[]> => {
  const fields = await listActiveFields(tx, organizationId, record.form);
  if (!fields.length) return [];
  const values = await savedValues(tx, organizationId, record);
  return fields.map((field) => ({ ...field, value: values.get(field.id) ?? null }));
};

/** The saved values of some fields for the rows of a list: record ID, then field ID. One query for the whole page. */
export const readListValues = async (tx: Tx, organizationId: string, form: "LEAD" | "APPLICATION", recordIds: string[], fieldIds: string[]) => {
  const values = new Map<string, Record<string, string>>();
  if (!recordIds.length || !fieldIds.length) return values;
  const rows = await tx.customFieldValue.findMany({
    where: { organizationId, fieldId: { in: fieldIds }, ...(form === "LEAD" ? { leadId: { in: recordIds } } : { applicationId: { in: recordIds } }) },
    select: { leadId: true, applicationId: true, fieldId: true, value: true },
  });
  for (const { leadId, applicationId, fieldId, value } of rows) {
    const recordId = (form === "LEAD" ? leadId : applicationId)!;
    values.set(recordId, { ...values.get(recordId), [fieldId]: value });
  }
  return values;
};

/** What was entered with each payment, also in fields that are hidden now, because a payment never changes. */
export const readPaymentAnswers = async (tx: Tx, organizationId: string, studentId: string): Promise<Map<string, FieldAnswer[]>> => {
  const rows = await tx.customFieldValue.findMany({
    where: { organizationId, studentId, entryId: { not: null } },
    orderBy: inOrder.map((field) => ({ field })),
    select: { entryId: true, value: true, field: { select: definitionSelect } },
  });
  const answers = new Map<string, FieldAnswer[]>();
  for (const { entryId, value, field } of rows) answers.set(entryId!, [...(answers.get(entryId!) ?? []), { ...toDefinition(field), value }]);
  return answers;
};

const formChanged = () => new ApiError(409, "FORM_CHANGED", "The fields of this form have changed. Refresh the page and fill it in again.");

type Change = { field: FieldDefinition; value: string | null };
/**
 * Checks what a form sent and returns what differs from the saved values. A field that was not sent stays as it is, but a
 * required one must have a value afterwards. Call it only where a person saves that form.
 */
export const checkAnswers = async (
  tx: Tx,
  organizationId: string,
  form: CustomFieldForm,
  answers: CustomFieldAnswers,
  saved: Map<string, string> = new Map(),
): Promise<Change[]> => {
  await lockFieldsForSave(tx, organizationId, form);
  const fields = await listActiveFields(tx, organizationId, form);
  const sent = new Map(Object.entries(answers).map(([id, value]) => [id, value?.trim() || null]));
  const known = new Set(fields.map(({ id }) => id));
  // A field that was deleted while the form was open. What was typed there must not disappear silently.
  if ([...sent].some(([id, value]) => value && !known.has(id))) throw formChanged();

  const changes: Change[] = [];
  for (const field of fields) {
    const before = saved.get(field.id) ?? null, text = sent.has(field.id) ? sent.get(field.id)! : before;
    if (!text) {
      if (field.isRequired)
        throw new ApiError(400, "VALIDATION_ERROR", `Fill in "${field.label}". It is required. If you do not see it, refresh the page.`);
      if (before) changes.push({ field, value: null });
      continue;
    }
    // An unchanged value stays valid, also when its option was switched off meanwhile.
    if (text === before) continue;
    const result = readCustomFieldValue(field, text);
    if ("problem" in result) throw new ApiError(400, "VALIDATION_ERROR", result.problem);
    if (result.value !== before) changes.push({ field, value: result.value });
  }
  return changes;
};

const AUDITED = { LEAD: "Lead", APPLICATION: "CollegeApplication", CONSULTANCY_PAYMENT: "ConsultancyEntry" } as const;

/** Saves checked values. The history names the fields, never what was entered. */
export const storeAnswers = async (tx: Tx, actor: ValueActor, record: FieldRecord, changes: Change[]) => {
  if (!changes.length) return;
  const { organizationId } = actor, { form, ...ids } = record;
  for (const { field, value } of changes) {
    const where = { organizationId, fieldId: field.id, ...recordWhere(record) };
    if (value === null) await tx.customFieldValue.deleteMany({ where });
    else if (!(await tx.customFieldValue.updateMany({ where, data: { value } })).count)
      await tx.customFieldValue.create({ data: { organizationId, fieldId: field.id, ...ids, value }, select: { id: true } });
  }
  await tx.auditLog.create({
    data: {
      organizationId,
      actorUserId: actor.userId,
      action: "custom_field.values_saved",
      recordType: AUDITED[form],
      recordId: Object.values(recordWhere(record))[0]!,
      metadata: { fields: changes.map(({ field, value }) => ({ id: field.id, label: field.label, change: value === null ? "cleared" : "filled" })) },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    },
  });
};

/** Checks and saves the extra fields of a lead or an application. Saves of the same record wait for each other. */
export const saveAnswers = async (tx: Tx, actor: ValueActor, record: Exclude<FieldRecord, { form: "CONSULTANCY_PAYMENT" }>, answers: CustomFieldAnswers) => {
  const recordId = Object.values(recordWhere(record))[0]!;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`custom-field-values:${recordId}`}, 0))`;
  await storeAnswers(tx, actor, record, await checkAnswers(tx, actor.organizationId, record.form, answers, await savedValues(tx, actor.organizationId, record)));
};

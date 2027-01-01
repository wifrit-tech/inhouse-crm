import { calendarDay } from "@/features/batches/types";

export type CustomFieldType = "TEXT" | "NUMBER" | "DATE" | "DROPDOWN" | "CHECKBOX";
export const FIELD_TYPES: Record<CustomFieldType, string> = { TEXT: "Text", NUMBER: "Number", DATE: "Date", DROPDOWN: "Dropdown", CHECKBOX: "Checkbox (Yes / No)" };

/** An extra field as a form shows it. */
export interface CustomFieldDefinition {
  id: string;
  label: string;
  type: CustomFieldType;
  hint: string | null;
  isRequired: boolean;
  options: Array<{ id: string; label: string; isActive: boolean }>;
}
/** The same field with what a record has in it. */
export interface CustomFieldAnswer extends CustomFieldDefinition { value: string | null }
/** What a form holds, by field ID. Empty means not filled in. */
export type FieldValues = Record<string, string>;

export const savedValues = (answers: CustomFieldAnswer[] | undefined): FieldValues =>
  Object.fromEntries((answers ?? []).map(({ id, value }) => [id, value ?? ""]));

export const answerText = ({ type, options, value }: CustomFieldAnswer): string => {
  if (!value) return "";
  if (type === "DATE") return calendarDay(value);
  if (type === "CHECKBOX") return value === "YES" ? "Yes" : "No";
  return type === "DROPDOWN" ? (options.find(({ id }) => id === value)?.label ?? "") : value;
};

/** The required fields that are still empty, with what to tell the user. */
export const missingFields = (fields: CustomFieldDefinition[], values: FieldValues): Record<string, string> =>
  Object.fromEntries(fields.filter(({ id, isRequired }) => isRequired && !values[id]?.trim()).map(({ id, label }) => [id, `Fill in "${label}".`]));

/** One form in Settings > Custom Fields. */
export interface CustomFieldFormData {
  key: string;
  label: string;
  maxFields: number;
  /** Saved records on which a new field starts empty. Null for payments, which never change. */
  recordCount: number | null;
  fields: ManagedField[];
  builtInFields: ManagedBuiltInField[];
}
/** One of the CRM's own fields in Settings > Custom Fields. */
export interface ManagedBuiltInField {
  key: string;
  /** The part of the form, when the form has several. */
  section: string | null;
  originalLabel: string;
  label: string;
  hint: string | null;
  /** The CRM's own help text is a safety note and always stays. */
  keepsHint: boolean;
  isHidden: boolean;
  canRename: boolean;
  /** Why it cannot be hidden, or what hiding it changes. One of them is set. */
  neededFor: string | null;
  hideEffect: string | null;
}
/** Null puts the original back. */
export interface BuiltInFieldInput { label: string | null; hint: string | null }
export interface ManagedField extends Omit<CustomFieldDefinition, "options"> {
  isHidden: boolean;
  options: Array<{ id: string; label: string; isActive: boolean; isUsed: boolean }>;
  /** Records that have something in this field. */
  valueCount: number;
  emptyCount: number | null;
  version: string;
}
export interface FieldInput {
  label: string;
  type?: CustomFieldType;
  hint: string | null;
  isRequired: boolean;
  options?: Array<{ id?: string; label: string; isActive: boolean }>;
  version?: string;
}

/** What a required field means for records that were saved without it. */
export const requiredWarning = (form: CustomFieldFormData, emptyCount: number | null): string => {
  if (!emptyCount) return "";
  const many = emptyCount !== 1;
  return form.key === "lead"
    ? `This field is empty on ${emptyCount} saved ${many ? "leads" : "lead"}. Each of them can be edited again only after this field is filled in. Calls, bulk updates and imports are not affected.`
    : `This field is empty on ${emptyCount} saved ${many ? "applications" : "application"}. Their Additional Details can be saved again only after this field is filled in. Nothing else on the application is affected.`;
};

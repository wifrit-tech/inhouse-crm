"use client";

import { DateInput } from "@/components/ui/DateInput";
import { Input, RadioGroup, Select } from "@/components/ui/Input";
import { switchedOff } from "@/features/dropdowns/options";
import type { CustomFieldDefinition, FieldValues } from "./types";

/** The extra fields of a form. The parent lays them out and keeps the values. */
export function CustomFieldInputs({ fields, values, saved = {}, errors = {}, onChange }: {
  fields: CustomFieldDefinition[];
  values: FieldValues;
  /** What the record had when the form opened. A chosen option that was switched off later stays in its list. */
  saved?: FieldValues;
  errors?: Record<string, string>;
  onChange: (id: string, value: string) => void;
}) {
  return fields.map(({ id, label, type, hint, isRequired, options }) => {
    const shared = { label, hint: hint ?? undefined, error: errors[id], required: isRequired };
    const value = values[id] ?? "", set = (next: string) => onChange(id, next);
    if (type === "DATE") return <DateInput key={id} {...shared} value={value} onChange={set} />;
    if (type === "CHECKBOX")
      return (
        <RadioGroup
          key={id}
          {...shared}
          value={value}
          onChange={set}
          options={[{ value: "YES", label: "Yes" }, { value: "NO", label: "No" }, ...(isRequired ? [] : [{ value: "", label: "Not answered" }])]}
        />
      );
    if (type === "DROPDOWN")
      return (
        <Select
          key={id}
          {...shared}
          aria-label={label}
          placeholder="Select"
          value={value}
          onChange={(event) => set(event.target.value)}
          options={options.filter((option) => option.isActive || option.id === saved[id]).map((option) => ({ value: option.id, label: option.isActive ? option.label : switchedOff(option.label) }))}
        />
      );
    return (
      <Input key={id} {...shared} aria-label={label} inputMode={type === "NUMBER" ? "decimal" : undefined} maxLength={type === "NUMBER" ? 18 : 500} value={value} onChange={(event) => set(event.target.value)} />
    );
  });
}

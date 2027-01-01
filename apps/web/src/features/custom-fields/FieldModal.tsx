"use client";

import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { FIELD_TYPES, requiredWarning, type CustomFieldFormData, type CustomFieldType, type FieldInput, type ManagedField } from "./types";

const FORM = "custom-field";
/** `key` tells new rows apart until the server gives them an ID. */
type OptionRow = { key: number; id?: string; label: string; isActive: boolean; isUsed: boolean };

/** Adds a field, or changes the given one. `onSave` returns the reason when the change was refused. */
export function FieldModal({ form, field, onClose, onSave }: {
  form: CustomFieldFormData;
  field: ManagedField | null;
  onClose: () => void;
  onSave: (input: FieldInput) => Promise<string | null>;
}) {
  const [label, setLabel] = useState(field?.label ?? "");
  const [type, setType] = useState<CustomFieldType>(field?.type ?? "TEXT");
  const [hint, setHint] = useState(field?.hint ?? "");
  const [isRequired, setIsRequired] = useState(field?.isRequired ?? false);
  const [rows, setRows] = useState<OptionRow[]>(() => field?.options.map((option, key) => ({ key, ...option })) ?? []);
  const [nextKey, setNextKey] = useState(field?.options.length ?? 0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const hasOptions = type === "DROPDOWN";
  const warning = isRequired && !field?.isRequired ? requiredWarning(form, field ? field.emptyCount : form.recordCount) : "";

  const addRow = () => {
    setRows([...rows, { key: nextKey, label: "", isActive: true, isUsed: false }]);
    setNextKey(nextKey + 1);
  };
  const changeRow = (key: number, change: Partial<OptionRow>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const moveRow = (index: number, by: -1 | 1) => {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    setRows(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (hasOptions && !rows.length) { setError("Add at least one option."); return; }
    setBusy(true);
    const reason = await onSave({
      label: label.trim(),
      ...(field ? {} : { type }),
      hint: hint.trim() || null,
      isRequired,
      ...(hasOptions ? { options: rows.map(({ id, label: name, isActive }) => ({ ...(id ? { id } : {}), label: name.trim(), isActive })), ...(field ? { version: field.version } : {}) } : {}),
    });
    setBusy(false);
    if (reason) setError(reason);
    else onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={field ? "Edit Field" : `Add Field: ${form.label}`}
      size="md"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form={FORM} loading={busy}>{field ? "Save" : "Add"}</Button>
        </>
      }
    >
      <form id={FORM} onSubmit={submit} className="space-y-4">
        <Input label="Name" aria-label="Name" required autoFocus maxLength={100} value={label} onChange={(event) => setLabel(event.target.value)} hint={field?.valueCount ? "The new name also shows on old records." : undefined} />
        <Select
          label="Type"
          aria-label="Type"
          required
          disabled={Boolean(field)}
          hint={field ? "The type cannot be changed, because saved values would no longer fit." : "The type cannot be changed later."}
          options={Object.entries(FIELD_TYPES).map(([value, name]) => ({ value, label: name }))}
          value={type}
          onChange={(event) => setType(event.target.value as CustomFieldType)}
        />
        <Input label="Help Text" aria-label="Help Text" maxLength={200} value={hint} onChange={(event) => setHint(event.target.value)} hint="Optional. Shown below the field, like this line." />
        {hasOptions && (
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-ink">Options<span className="ml-0.5 text-rose-500">*</span></legend>
            {rows.map((row, index) => (
              <div key={row.key} className="flex flex-wrap items-center gap-1.5">
                <div className="min-w-[140px] flex-1">
                  <Input aria-label={`Option ${index + 1}`} required maxLength={100} value={row.label} onChange={(event) => changeRow(row.key, { label: event.target.value })} className={row.isActive ? undefined : "text-ink-muted"} />
                </div>
                <Button size="sm" variant="ghost" className="px-1.5" disabled={index === 0} aria-label={`Move option ${index + 1} up`} icon={<ArrowUp className="h-3.5 w-3.5" />} onClick={() => moveRow(index, -1)} />
                <Button size="sm" variant="ghost" className="px-1.5" disabled={index === rows.length - 1} aria-label={`Move option ${index + 1} down`} icon={<ArrowDown className="h-3.5 w-3.5" />} onClick={() => moveRow(index, 1)} />
                {row.id && <Button size="sm" variant="secondary" aria-label={`Switch ${row.isActive ? "off" : "on"} option ${index + 1}`} onClick={() => changeRow(row.key, { isActive: !row.isActive })}>{row.isActive ? "Switch Off" : "Switch On"}</Button>}
                {!row.isUsed && <Button size="sm" variant="danger" aria-label={`Delete option ${index + 1}`} onClick={() => setRows(rows.filter(({ key }) => key !== row.key))}>Delete</Button>}
              </div>
            ))}
            <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={addRow}>Add Option</Button>
            {rows.some(({ isUsed }) => isUsed) && <p className="text-xs text-ink-muted">A used option can only be switched off. Old records keep it, and nobody can choose it again.</p>}
          </fieldset>
        )}
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" checked={isRequired} onChange={(event) => setIsRequired(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-borderline accent-indigo-600" />
          Required
        </label>
        {warning && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{warning}</p>}
        {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      </form>
    </Modal>
  );
}

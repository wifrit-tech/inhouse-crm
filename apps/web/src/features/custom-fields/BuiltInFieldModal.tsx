"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import type { BuiltInFieldInput, ManagedBuiltInField } from "./types";

const FORM = "built-in-field";

/** Changes the name and help text of one of the CRM's own fields. `onSave` returns the reason when the change was refused. */
export function BuiltInFieldModal({ field, onClose, onSave }: {
  field: ManagedBuiltInField;
  onClose: () => void;
  onSave: (input: BuiltInFieldInput) => Promise<string | null>;
}) {
  const [label, setLabel] = useState(field.label);
  const [hint, setHint] = useState(field.hint ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isChanged = field.label !== field.originalLabel || Boolean(field.hint);

  const save = async (input: BuiltInFieldInput) => {
    if (busy) return;
    setBusy(true);
    const reason = await onSave(input);
    setBusy(false);
    if (reason) setError(reason);
    else onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save({ label: label.trim(), hint: hint.trim() || null });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit Field"
      subtitle={[field.section, field.originalLabel].filter(Boolean).join(" · ")}
      size="md"
      footer={
        <>
          {isChanged && <Button variant="secondary" disabled={busy} className="mr-auto" onClick={() => void save({ label: null, hint: null })}>Reset to Original</Button>}
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form={FORM} loading={busy}>Save</Button>
        </>
      }
    >
      <form id={FORM} onSubmit={submit} className="space-y-4">
        <Input label="Name" aria-label="Name" required autoFocus maxLength={100} value={label} onChange={(event) => setLabel(event.target.value)} hint={`The original name is "${field.originalLabel}".`} />
        <Input
          label="Help Text"
          aria-label="Help Text"
          maxLength={200}
          value={hint}
          onChange={(event) => setHint(event.target.value)}
          hint={field.keepsHint ? "Optional. Shown below the safety note of the CRM, which always stays." : "Optional. Shown below the field instead of the CRM's own help text, if it has one."}
        />
        <p className="rounded-lg bg-subtle p-3 text-xs text-ink-secondary">Only the form changes. Lists, reports, exports, receipts and the CSV import keep the original name.</p>
        {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      </form>
    </Modal>
  );
}

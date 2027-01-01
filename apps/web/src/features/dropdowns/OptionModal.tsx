"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import type { Dropdown, DropdownOption } from "./types";

const FORM = "dropdown-option";

/** Adds an option, or renames the given one. `onSave` returns the reason when the change was refused. */
export function OptionModal({ list, option, onClose, onSave }: {
  list: Dropdown;
  option: DropdownOption | null;
  onClose: () => void;
  onSave: (label: string, worksLike: string) => Promise<string | null>;
}) {
  const [label, setLabel] = useState(option?.label ?? "");
  const [worksLike, setWorksLike] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const asksWorksLike = !option && list.needsWorksLike;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const reason = await onSave(label.trim(), worksLike);
    setBusy(false);
    if (reason) setError(reason);
    else onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={option ? "Rename Option" : `Add Option: ${list.label}`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={FORM} loading={busy}>{option ? "Save" : "Add"}</Button>
        </>
      }
    >
      <form id={FORM} onSubmit={submit} className="space-y-4">
        <Input label="Name" required autoFocus maxLength={100} value={label} onChange={(event) => setLabel(event.target.value)} hint={option ? "The new name also shows on old records." : undefined} />
        {asksWorksLike && (
          <Select
            label="Works Like"
            required
            placeholder="Choose an option"
            hint="The new option follows the same rules, counts and filters as this one. It cannot be changed later."
            options={list.options.filter(({ isBuiltIn, isAutomatic }) => isBuiltIn && !isAutomatic).map((item) => ({ value: item.code, label: item.label }))}
            value={worksLike}
            onChange={(event) => setWorksLike(event.target.value)}
          />
        )}
        {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      </form>
    </Modal>
  );
}

"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { orgApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";

/** Translators are lookup values of the category "translator". Org Hub, Lookups renames or deactivates them. */
export function AddTranslatorModal({ existing, onClose, onAdded }: { existing: string[]; onClose: () => void; onAdded: (id: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const label = name.trim().replace(/\s+/g, " ");
    if (!label) return setError("Enter the translator's name.");
    if (existing.some((item) => item.toLowerCase() === label.toLowerCase())) return setError("This translator already exists. If it is not in the list, it is inactive.");
    setBusy(true);
    try {
      const created = unwrapData<{ id: string }>(await orgApi.createLookup({ category: "translator", code: label.toUpperCase(), label }));
      toast.success("Translator added");
      onAdded(created.id);
    } catch (failure) {
      toast.error("Translator was not added", errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="sm"
      title="Add Translator"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="add-translator" loading={busy}>Add</Button>
        </>
      }
    >
      <form id="add-translator" onSubmit={save}>
        <Input
          autoFocus
          label="Name"
          required
          maxLength={100}
          value={name}
          error={error}
          hint="A person or an agency."
          onChange={(event) => {
            setName(event.target.value);
            setError("");
          }}
        />
      </form>
    </Modal>
  );
}

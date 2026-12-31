"use client";

import React, { useState } from "react";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { orgApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import type { TranslationReference } from "./types";

type Translators = TranslationReference["translators"];

/** The chosen translator. With a single active translator there is nothing to choose. */
export function useTranslator(translators: Translators) {
  const [chosenId, setChosenId] = useState("");
  const [added, setAdded] = useState<Translators>([]);
  // A new translator is shown at once, before the list is loaded again.
  const known = [...translators, ...added.filter(({ id }) => !translators.some((item) => item.id === id))];
  const available = known.filter(({ isActive }) => isActive);
  return { known, available, setChosenId, setAdded, translatorId: chosenId || (available.length === 1 ? available[0]!.id : "") };
}

/** Search a translator, or type a new name to add one. */
export function TranslatorSelect({ choice, onAdded }: { choice: ReturnType<typeof useTranslator>; onAdded: () => void }) {
  const toast = useToast();
  const { known, available, translatorId, setChosenId, setAdded } = choice;

  /** Translators are lookup values of the category "translator". Org Hub, Lookups renames or deactivates them. */
  const create = async (name: string) => {
    if (known.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      toast.error("Translator was not added", "This translator exists but is inactive. Activate it in Org Hub, Lookups.");
      return false;
    }
    try {
      const { id } = unwrapData<{ id: string }>(await orgApi.createLookup({ category: "translator", code: name.toUpperCase(), label: name }));
      setAdded((current) => [...current, { id, name, isActive: true }]);
      setChosenId(id);
      toast.success("Translator added");
      onAdded();
      return true;
    } catch (error) {
      toast.error("Translator was not added", errorText(error));
      return false;
    }
  };

  return (
    <MultiSelect
      single
      required
      inline
      label="Translator"
      placeholder="Select or add a translator…"
      options={available.map(({ id, name }) => ({ value: id, label: name }))}
      values={translatorId ? [translatorId] : []}
      onChange={([id]) => setChosenId(id ?? "")}
      onCreate={create}
    />
  );
}

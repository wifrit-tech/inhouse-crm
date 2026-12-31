"use client";

import React, { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { translationsApi } from "@/lib/api";
import { TranslatorSelect, useTranslator } from "./TranslatorSelect";
import type { TranslationReference, TranslationRow } from "./types";

/** Sends one pending student to a translator. The status becomes Applied. */
export function SendTranslationModal({ row, translators, onClose, onChanged }: {
  row: TranslationRow;
  translators: TranslationReference["translators"];
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const translator = useTranslator(translators);
  const { translatorId } = translator;
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!translatorId) return;
    setBusy(true);
    try {
      await translationsApi.apply({ applicationIds: [row.applicationId], translatorId, remarks: remarks.trim() || null });
      toast.success("Sent to translation", `${row.fullName} is now Applied.`);
      onClose();
    } catch (error) {
      toast.error("Nothing was saved", errorText(error));
      setBusy(false);
    }
    onChanged();
  };

  return (
    <Modal
      open
      title="Send to Translation"
      subtitle={`${row.fullName} · ${row.college}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="send-translation" loading={busy} disabled={!translatorId} icon={<Send className="h-4 w-4" />}>Apply</Button>
        </>
      }
    >
      <form id="send-translation" onSubmit={send} className="space-y-4">
        <TranslatorSelect choice={translator} onAdded={onChanged} />
        <Input label="Remarks (Optional)" maxLength={500} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
      </form>
    </Modal>
  );
}

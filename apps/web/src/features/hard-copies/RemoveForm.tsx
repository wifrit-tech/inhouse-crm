"use client";

import React, { useState } from "react";
import { HARD_COPY_LABELS, HARD_COPY_REMOVAL_LABELS, HARD_COPY_REMOVALS, type HardCopyDocument, type HardCopyRemoval } from "@crm/shared/hard-copies";
import { Button } from "@/components/ui/Button";
import { RadioGroup, Textarea } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { ApiError } from "@/lib/api-client";
import { hardCopiesApi } from "./types";

const REMOVALS = HARD_COPY_REMOVALS.map((value) => ({ value, label: HARD_COPY_REMOVAL_LABELS[value] }));

/** Takes one mark away. It stands below its document in the popup. */
export function RemoveForm({ studentId, document, onSaving, onCancel, onRemoved }: {
  studentId: string;
  document: HardCopyDocument;
  onSaving: (saving: boolean) => void;
  onCancel: () => void;
  /** Also called when somebody else removed it first, to show the state of now. */
  onRemoved: () => void;
}) {
  const toast = useToast();
  const [removal, setRemoval] = useState<HardCopyRemoval | "">("");
  const [reason, setReason] = useState("");
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setAsked(true);
    if (!removal || !reason.trim()) return;
    setSaving(true);
    onSaving(true);
    try {
      await hardCopiesApi.remove(studentId, { document, removal, reason: reason.trim() });
      toast.success(removal === "RETURNED" ? `${HARD_COPY_LABELS[document]} returned to the student` : `${HARD_COPY_LABELS[document]} is no longer marked as received`);
      onRemoved();
    } catch (error) {
      toast.error("The mark was not removed", errorText(error));
      if (error instanceof ApiError && error.status === 409) onRemoved();
    } finally {
      setSaving(false);
      onSaving(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-rose-100 bg-rose-50/40 p-3">
      <RadioGroup label="Why is it removed?" required options={REMOVALS} value={removal} onChange={(value) => setRemoval(value as HardCopyRemoval)} error={asked && !removal ? "Choose one." : undefined} />
      <Textarea label="Reason" required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} error={asked && !reason.trim() ? "Write the reason." : undefined} />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" disabled={saving} onClick={onCancel}>Back</Button>
        <Button size="sm" variant="danger" loading={saving} onClick={() => void save()}>Remove</Button>
      </div>
    </div>
  );
}

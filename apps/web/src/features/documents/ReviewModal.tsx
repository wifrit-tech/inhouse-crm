"use client";

import React, { useState } from "react";
import type { VerificationLevel } from "@crm/shared/document-steps";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { ApiError } from "@/lib/api-client";
import { documentsApi } from "./types";

export interface Review {
  level: VerificationLevel;
  decision: "APPROVED" | "REJECTED";
  documentId: string;
  /** Such as "Passport Front". */
  name: string;
  student: string;
}

/** Confirms one decision of one level. A rejection needs a reason. */
export function ReviewModal({ review, onClose, onSaved }: { review: Review; onClose: () => void; onSaved: () => void }) {
  const { level, decision, documentId, name, student } = review;
  const toast = useToast();
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const rejecting = decision === "REJECTED";

  const save = async () => {
    const note = remarks.trim();
    if (rejecting && !note) return setError("Write the reason. The student will see it.");
    setSaving(true);
    try {
      await documentsApi.decide(level, documentId, { decision, ...(note ? { remarks: note } : {}) });
      toast.success(rejecting ? "Document rejected" : level === 1 ? "Approved. It is now in Verification 2" : "Document verified");
      onSaved();
      onClose();
    } catch (failure) {
      toast.error("The decision was not saved", errorText(failure));
      setSaving(false);
      // Somebody else decided it, or a newer file came. The page then shows the state of now.
      if (failure instanceof ApiError && failure.status === 409) {
        onSaved();
        onClose();
      }
    }
  };

  return (
    <Modal
      open
      size="sm"
      title={`${rejecting ? "Reject" : "Approve"} ${name}`}
      subtitle={`${student} · Verification ${level}`}
      onClose={() => !saving && onClose()}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Back</Button>
          <Button variant={rejecting ? "danger" : "primary"} loading={saving} onClick={() => void save()}>{rejecting ? "Reject" : "Approve"}</Button>
        </>
      }
    >
      <Textarea
        label={rejecting ? "Reason" : "Note (optional)"}
        required={rejecting}
        maxLength={1000}
        value={remarks}
        error={error}
        hint={rejecting ? "The student sees this reason and can upload the document again." : "Only staff see this note."}
        onChange={(event) => {
          setRemarks(event.target.value);
          setError("");
        }}
      />
    </Modal>
  );
}

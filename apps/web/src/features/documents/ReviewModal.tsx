"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { documentsApi, type StudentFile } from "./types";

export function ReviewModal({ studentId, file, onClose, onSaved }: { studentId: string; file: StudentFile; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<"VERIFIED" | "REJECTED" | null>(null);

  const save = async (decision: "VERIFIED" | "REJECTED") => {
    const note = remarks.trim();
    if (decision === "REJECTED" && !note) return setError("Write the reason. The student will see it.");
    setSaving(decision);
    try {
      await documentsApi.review(studentId, file.id, { decision, ...(note ? { remarks: note } : {}) });
      toast.success(decision === "VERIFIED" ? "Document verified" : "Document rejected");
      onSaved();
      onClose();
    } catch (failure) {
      toast.error("The decision was not saved", errorText(failure));
      setSaving(null);
    }
  };

  return (
    <Modal
      open
      size="sm"
      title={`Verify ${file.name}`}
      subtitle={file.fileName}
      onClose={() => !saving && onClose()}
      footer={
        <>
          <Button variant="danger" loading={saving === "REJECTED"} disabled={Boolean(saving)} onClick={() => void save("REJECTED")}>Reject</Button>
          <Button loading={saving === "VERIFIED"} disabled={Boolean(saving)} onClick={() => void save("VERIFIED")}>Verify</Button>
        </>
      }
    >
      <Textarea
        label="Remarks"
        aria-label="Remarks"
        maxLength={1000}
        value={remarks}
        error={error}
        hint="Required to reject. The student sees the reason of a rejection."
        onChange={(event) => {
          setRemarks(event.target.value);
          setError("");
        }}
      />
    </Modal>
  );
}

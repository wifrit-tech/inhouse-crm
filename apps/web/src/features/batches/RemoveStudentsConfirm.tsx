"use client";

import React, { useState } from "react";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi } from "@/lib/api";
import { MAX_STUDENTS } from "./AddStudentsModal";
import { ConfirmModal } from "./ConfirmModal";
import { batchLabel, errorText, type BatchStudentRow } from "./types";

/** Takes the students out of their batches. The students themselves are never deleted. */
export function RemoveStudentsConfirm({ students, onClose, onRemoved }: { students: BatchStudentRow[]; onClose: () => void; onRemoved: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const only = students.length === 1 ? students[0]! : null;

  const remove = async () => {
    setBusy(true);
    const byBatch = new Map<string, string[]>();
    for (const { batchId, studentId } of students) if (batchId) byBatch.set(batchId, [...(byBatch.get(batchId) ?? []), studentId]);
    let removed = 0;
    try {
      for (const [batchId, ids] of byBatch)
        for (let start = 0; start < ids.length; start += MAX_STUDENTS) {
          const part = ids.slice(start, start + MAX_STUDENTS);
          await batchesApi.removeStudents(batchId, part);
          removed += part.length;
        }
      toast.success(removed === 1 ? "Student removed from the batch" : `${removed} students removed from their batches`);
    } catch (error) {
      toast.error(removed ? `Only ${removed} of ${students.length} students were removed` : "Students were not removed", errorText(error));
    } finally {
      setBusy(false);
      onRemoved();
    }
  };

  return (
    <ConfirmModal title={only ? "Remove student from batch?" : `Remove ${students.length} students?`} confirmLabel="Remove" busy={busy} onConfirm={remove} onClose={onClose}>
      {only ? (
        <p><span className="font-medium text-ink">{only.fullName}</span> will leave batch {only.batchName ? batchLabel({ batchNo: only.batchNo, name: only.batchName }) : ""}.</p>
      ) : (
        <p>These students will leave their batches.</p>
      )}
      <p className="mt-2">Only the batch place is removed. The student, documents and payments stay as they are.</p>
    </ConfirmModal>
  );
}

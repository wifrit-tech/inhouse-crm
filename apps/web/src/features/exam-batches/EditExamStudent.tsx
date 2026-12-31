"use client";

import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { momentText } from "@/features/translations/types";
import { examBatchesApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { TYPE_LABELS, type ExamBatchRow, type ExamResult, type ExamStudentRow } from "./types";

const RESULTS: Array<{ value: ExamResult; label: string }> = [
  { value: "PENDING", label: "Scheduled (result pending)" }, { value: "PASSED", label: "Passed" }, { value: "FAILED", label: "Failed" },
];

/** Changes one student: the exam batch, the result, or both. Date, time and link belong to the whole batch. */
export function EditExamStudent({ row, onClose, onChanged, onEditBatch }: {
  row: ExamStudentRow;
  onClose: () => void;
  onChanged: () => void;
  onEditBatch: (batchId: string) => void;
}) {
  const toast = useToast();
  const { examBatchId, memberId, examType } = row;
  const current: ExamResult = row.status === "SCHEDULED" || !memberId ? "PENDING" : (row.status as ExamResult);
  const [batches, setBatches] = useState<ExamBatchRow[]>([]);
  const [batchId, setBatchId] = useState(examBatchId ?? "");
  const [result, setResult] = useState<ExamResult>(current);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    // The newest 100 batches. A student stays with the same type of exam.
    examBatchesApi.list({ pageSize: 100, ...(examType ? { type: examType } : {}) }).then(
      (response) => active && setBatches(unwrapList<ExamBatchRow>(response).items),
      (error) => active && toast.error("Could not load the exam batches", errorText(error)),
    );
    return () => { active = false; };
  }, [examType, toast]);

  const options = batches.map(({ id, name, type, examAt }) => ({ value: id, label: `${name} (${TYPE_LABELS[type]})`, hint: momentText(examAt) }));
  // The current batch can be older than the newest 100.
  if (examBatchId && row.examName && row.examType && !options.some(({ value }) => value === examBatchId))
    options.unshift({ value: examBatchId, label: `${row.examName} (${TYPE_LABELS[row.examType]})`, hint: momentText(row.examAt) });
  const moved = batchId !== (examBatchId ?? "");
  const hasResult = current !== "PENDING";

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!batchId) return;
    setBusy(true);
    let saved = false;
    try {
      let member = memberId;
      if (moved) {
        if (examBatchId && memberId) member = unwrapData<{ id: string }>(await examBatchesApi.moveStudent(examBatchId, memberId, batchId)).id;
        else await examBatchesApi.addStudents(batchId, [row.applicationId]);
        saved = true;
      }
      if (member && result !== current) await examBatchesApi.setResult(batchId, member, result);
      toast.success("Student updated", row.fullName);
      onChanged();
      onClose();
    } catch (error) {
      toast.error(saved ? "The batch was changed, but the status was not saved" : "Nothing was saved", errorText(error));
      onChanged();
      // The old batch is no longer right after a move, so the form cannot be sent again.
      if (saved) onClose();
      else setBusy(false);
    }
  };

  return (
    <Modal
      open
      title="Edit Student Exam"
      subtitle={`${row.fullName} · ${row.registrationId} · ${row.college}`}
      onClose={onClose}
      footer={
        <>
          {examBatchId && <Button variant="ghost" className="mr-auto" disabled={busy} onClick={() => onEditBatch(examBatchId)}>Edit Date, Time or Link</Button>}
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="edit-exam-student" loading={busy} disabled={!batchId || (!moved && result === current)}>Save</Button>
        </>
      }
    >
      <form id="edit-exam-student" onSubmit={save} className="space-y-4">
        <MultiSelect
          single
          required
          inline
          label="Exam Batch"
          placeholder="Select exam batch…"
          disabled={hasResult}
          hint={hasResult ? "To change the batch, first save the status as Scheduled." : undefined}
          options={options}
          values={batchId ? [batchId] : []}
          onChange={([id]) => setBatchId(id ?? "")}
        />
        <Select
          label="Exam Status"
          disabled={!memberId}
          hint={memberId ? "The student sees this in the portal." : "Save an exam batch first. Then you can set the result."}
          value={result}
          options={RESULTS}
          onChange={(event) => setResult(event.target.value as ExamResult)}
        />
      </form>
    </Modal>
  );
}

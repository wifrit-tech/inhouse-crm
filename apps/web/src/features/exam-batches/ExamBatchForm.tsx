"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { examBatchesApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { MAX_STUDENTS, StudentPicker } from "./StudentPicker";
import { fromExamAt, toExamAt, TYPE_LABELS, type ExamBatchDetail, type ExamType } from "./types";

/** Creating also chooses the students. Editing changes only the details. */
export function ExamBatchForm({ batch, onClose, onSaved }: { batch: ExamBatchDetail | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const start = batch ? fromExamAt(batch.examAt) : { date: "", time: "" };
  const [name, setName] = useState(batch?.name ?? "");
  const [type, setType] = useState<ExamType>(batch?.type ?? "WRITTEN");
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [meetingUrl, setMeetingUrl] = useState(batch?.meetingUrl ?? "");
  const [instructions, setInstructions] = useState(batch?.instructions ?? "");
  const [applicationIds, setApplicationIds] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);

  const wrong = {
    name: !name.trim() && "Enter a name.",
    date: !date && "Enter the exam date.",
    time: !time && "Enter the exam time.",
    meetingUrl: Boolean(meetingUrl.trim()) && !/^https:\/\/\S+$/i.test(meetingUrl.trim()) && "The link must start with https://.",
  };
  const errorOf = (field: keyof typeof wrong) => (submitted && wrong[field]) || undefined;
  const wrongCount = !batch && (!applicationIds.length || applicationIds.length > MAX_STUDENTS);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.values(wrong).some(Boolean) || wrongCount) return;
    const details = { name: name.trim(), examAt: toExamAt(date, time), meetingUrl: meetingUrl.trim() || null, instructions: instructions.trim() || null };
    setBusy(true);
    try {
      const { id } = unwrapData<{ id: string }>(await (batch ? examBatchesApi.update(batch.id, details) : examBatchesApi.create({ ...details, type, applicationIds })));
      toast.success(batch ? "Exam batch updated" : "Exam batch created");
      onSaved(id);
    } catch (error) {
      toast.error("Exam batch was not saved", errorText(error));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size={batch ? "lg" : "xl"}
      title={batch ? "Edit Exam Batch" : "Create Exam Batch"}
      subtitle={batch ? "After a change, send the details to the students again." : "Students of one batch have the same exam, time and meeting link."}
      onClose={onClose}
      footer={
        <>
          {submitted && wrongCount && <span className="mr-auto text-xs text-rose-600">Select between 1 and {MAX_STUDENTS} students.</span>}
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="exam-batch-form" loading={busy}>{batch ? "Save" : "Create Batch"}</Button>
        </>
      }
    >
      <form id="exam-batch-form" noValidate onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Input label="Batch Name" required maxLength={120} placeholder="Written Exam - January" value={name} error={errorOf("name")} onChange={(event) => setName(event.target.value)} />
        <Select
          label="Exam Type"
          disabled={Boolean(batch)}
          value={type}
          options={Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          onChange={(event) => setType(event.target.value as ExamType)}
        />
        <DateInput label="Exam Date" required value={date} error={errorOf("date")} onChange={setDate} />
        <Input label="Exam Time (India)" required type="time" value={time} error={errorOf("time")} onChange={(event) => setTime(event.target.value)} />
        <div className="sm:col-span-2">
          <Input label="Meeting Link" type="url" maxLength={500} placeholder="https://meet.google.com/…" hint="You can also add it later." value={meetingUrl} error={errorOf("meetingUrl")} onChange={(event) => setMeetingUrl(event.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <Textarea label="Instructions (Optional)" maxLength={1000} placeholder="Sent to the students with the link." value={instructions} onChange={(event) => setInstructions(event.target.value)} />
        </div>
      </form>
      {!batch && <div className="mt-5 border-t border-borderline pt-4"><StudentPicker key={type} type={type} onSelect={setApplicationIds} /></div>}
    </Modal>
  );
}

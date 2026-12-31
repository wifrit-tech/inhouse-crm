"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, RadioGroup, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { admissionsApi } from "@/lib/api";
import { statusCodeOf } from "@/lib/cn";
import type { AdmissionApplication, LookupItem } from "@/lib/types";

const EXAM_STATUSES = [
  "PENDING",
  "SCHEDULED",
  "COMPLETED",
  "PASSED",
  "FAILED",
  "RESCHEDULED",
  "NOT_REQUIRED",
];
/** These need a mode, a date and a time. */
const PLANNED = ["SCHEDULED", "RESCHEDULED"];
const TYPES = { EXAM: "Exam", INTERVIEW: "Interview" };
const MODES = { ONLINE: "Online", OFFLINE: "Offline" };

export function toLocalInput(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The radio buttons, each with the ID of its lookup value. The value is found by code, or by label for one added by hand. */
const choices = (items: LookupItem[] | undefined, names: Record<string, string>) =>
  Object.entries(names).flatMap(([code, label]) => {
    const item = items?.find((value) => [value.code, value.label].some((text) => text?.trim().toUpperCase() === code));
    return item ? [{ value: item.id, label }] : [];
  });

/** An older value that is not one of the radio buttons stays saved until another one is chosen. */
const choiceHint = (options: Array<{ value: string }>, value: string, saved?: { id: string; label?: string } | null) => {
  if (!options.length) return "No options are set up yet. An administrator can add them in Org Hub & Roles, under Lookups.";
  if (value && saved?.id === value && !options.some((option) => option.value === value)) return `Saved earlier as "${saved.label || "another value"}".`;
  return undefined;
};

/** Exam or interview of one application, used by the application drawer and the Exam / Interview page. Change its `key` to fill it again. */
export function ExamInterviewForm({ application, onSaved }: { application: AdmissionApplication; onSaved: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState(statusCodeOf(application.examStatus) || "PENDING");
  const [typeId, setTypeId] = useState(application.examType?.id || "");
  const [modeId, setModeId] = useState(application.examMode?.id || "");
  const [examAt, setExamAt] = useState(toLocalInput(application.examAt));
  const [result, setResult] = useState(application.examResult || application.result || "");
  const [remarks, setRemarks] = useState(application.remarks || "");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  const types = choices(application.examTypes, TYPES);
  const modes = choices(application.examModes, MODES);
  const noun = types.find(({ value }) => value === typeId)?.label ?? TYPES.EXAM;
  const planned = PLANNED.includes(status);
  // Without options nobody could choose one, so saving stays possible.
  const typeRequired = status !== "NOT_REQUIRED" && types.length > 0;
  const modeRequired = planned && modes.length > 0;
  const errors = {
    type: typeRequired && !typeId ? "Choose Exam or Interview." : undefined,
    mode: modeRequired && !modeId ? `Choose Online or Offline for the ${noun.toLowerCase()}.` : undefined,
    examAt: planned && !examAt ? `Enter the ${noun.toLowerCase()} date and time.` : undefined,
  };
  const shown: Partial<typeof errors> = checked ? errors : {};

  const save = async () => {
    setChecked(true);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    try {
      await admissionsApi.updateExam(application.id, {
        examStatus: status,
        examTypeId: typeId || null,
        examModeId: modeId || null,
        examAt: examAt ? new Date(examAt).toISOString() : null,
        result: result.trim() || null,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      toast.success(`${noun} details saved`);
      onSaved();
    } catch (err) {
      toast.error(`${noun} details could not be saved`, err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <RadioGroup
          label="Exam Type"
          required={typeRequired}
          options={types}
          value={typeId}
          onChange={setTypeId}
          error={shown.type}
          hint={choiceHint(types, typeId, application.examType)}
        />
        <RadioGroup
          label={`${noun} Mode`}
          required={modeRequired}
          options={modes}
          value={modeId}
          onChange={setModeId}
          error={shown.mode}
          hint={choiceHint(modes, modeId, application.examMode)}
        />
        <Select
          label={`${noun} Status`}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={EXAM_STATUSES.map((s) => ({ value: s, label: s.replaceAll("_", " ") }))}
        />
        <Input
          label={`${noun} Date & Time`}
          type="datetime-local"
          required={planned}
          value={examAt}
          onChange={(e) => setExamAt(e.target.value)}
          error={shown.examAt}
        />
        <Input label={`${noun} Result`} value={result} onChange={(e) => setResult(e.target.value)} />
        <Input label="Remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </div>
      <Button loading={busy} onClick={save}>Save {noun} Details</Button>
    </div>
  );
}

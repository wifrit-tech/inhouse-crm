"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, RadioGroup, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { builtInFields } from "@/features/custom-fields/builtInFields";
import { chosenCodeOf, formChoices, ruleCodeOf, switchedOff } from "@/features/dropdowns/options";
import { admissionsApi } from "@/lib/api";
import type { AdmissionApplication, LookupItem } from "@/lib/types";

/** These need a mode, a date and a time. */
const PLANNED = ["SCHEDULED", "RESCHEDULED"];

export function toLocalInput(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Saved = AdmissionApplication["examType"];
/** The radio buttons. A saved option that is switched off stays until another one is chosen. */
const choices = (items: LookupItem[] = [], saved: Saved) => [
  ...items.map(({ id, label }) => ({ value: id, label })),
  ...(saved && !items.some(({ id }) => id === saved.id) ? [{ value: saved.id, label: switchedOff(saved.label || "Another value") }] : []),
];
const NO_OPTIONS = "No options are set up yet. An administrator can add them in Settings, under Dropdowns.";

/** Exam or interview of one application, used by the application drawer and the Exam / Interview page. Change its `key` to fill it again. */
export function ExamInterviewForm({ application, onSaved }: { application: AdmissionApplication; onSaved: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState(chosenCodeOf(application.examStatus) || "PENDING");
  const [typeId, setTypeId] = useState(application.examType?.id || "");
  const [modeId, setModeId] = useState(application.examMode?.id || "");
  const [examAt, setExamAt] = useState(toLocalInput(application.examAt));
  const [result, setResult] = useState(application.examResult || application.result || "");
  const [remarks, setRemarks] = useState(application.remarks || "");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  const types = choices(application.examTypes, application.examType);
  const modes = choices(application.examModes, application.examMode);
  const statuses = application.dropdowns?.["exam-status"], ruleCode = ruleCodeOf(statuses, status);
  const noun = [...(application.examTypes ?? []), application.examType].find((type) => type?.id === typeId)?.label || "Exam";
  const own = builtInFields(application.builtInFields);
  const planned = PLANNED.includes(ruleCode);
  // Without options nobody could choose one, so saving stays possible.
  const typeRequired = ruleCode !== "NOT_REQUIRED" && types.length > 0;
  const modeRequired = planned && modes.length > 0;
  const errors = {
    type: typeRequired && !typeId ? own.missing("examType", "Choose a type.") : undefined,
    mode: modeRequired && !modeId ? own.missing("examMode", `Choose a mode for the ${noun.toLowerCase()}.`) : undefined,
    examAt: planned && !examAt ? own.missing("examAt", `Enter the ${noun.toLowerCase()} date and time.`) : undefined,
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
        // Sent also while the fields are hidden, so saving never removes what they hold.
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
          label={own.name("examType", "Exam Type")}
          required={typeRequired}
          options={types}
          value={typeId}
          onChange={setTypeId}
          error={shown.type}
          hint={types.length ? own.hint("examType") : NO_OPTIONS}
        />
        <RadioGroup
          label={own.name("examMode", `${noun} Mode`)}
          required={modeRequired}
          options={modes}
          value={modeId}
          onChange={setModeId}
          error={shown.mode}
          hint={modes.length ? own.hint("examMode") : NO_OPTIONS}
        />
        <Select
          label={own.name("examStatus", `${noun} Status`)}
          hint={own.hint("examStatus")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={formChoices(statuses, application.examStatus)}
        />
        <Input
          label={own.name("examAt", `${noun} Date & Time`)}
          hint={own.hint("examAt")}
          type="datetime-local"
          required={planned}
          value={examAt}
          onChange={(e) => setExamAt(e.target.value)}
          error={shown.examAt}
        />
        {!own.isHidden("examResult") && <Input label={own.name("examResult", `${noun} Result`)} hint={own.hint("examResult")} value={result} onChange={(e) => setResult(e.target.value)} />}
        {!own.isHidden("examRemarks") && <Input label={own.name("examRemarks", "Remarks")} hint={own.hint("examRemarks")} value={remarks} onChange={(e) => setRemarks(e.target.value)} />}
      </div>
      <Button loading={busy} onClick={save}>Save {noun} Details</Button>
    </div>
  );
}

"use client";

import React from "react";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { optionChoices, optionName, useLeadOptions } from "./leadOptions";

export const CALL_OUTCOMES = [
  { value: "CALL_PICKUP", label: "Call Pickup" },
  { value: "SWITCH_OFF", label: "Switch Off" },
  { value: "NOT_REACHABLE", label: "Not Reachable" },
  { value: "NOT_ANSWERING", label: "Not Answering" },
  { value: "NUMBER_DOES_NOT_EXIST", label: "Number Does Not Exist" },
  { value: "INCOMING_NOT_AVAILABLE", label: "Incoming Not Available" },
  { value: "LEAD_DECLINE", label: "Lead Declined" },
  { value: "OTHER", label: "Other" },
];

const RESPONSES = [
  { value: "INTERESTED", label: "Interested" },
  { value: "NOT_SURE", label: "Not sure" },
  { value: "NOT_INTERESTED", label: "Not interested" },
  { value: "CALL_LATER", label: "Call later" },
];

const RESPONSE_TONES: Record<string, BadgeTone> = {
  INTERESTED: "emerald",
  NOT_SURE: "amber",
  NOT_INTERESTED: "rose",
  CALL_LATER: "sky",
};

export interface CallResult {
  outcome: string;
  outcomeReason: string;
  response: string;
  lostReason: string;
  /** Value of a datetime-local input. */
  nextDate: string;
  notes: string;
}

export const EMPTY_CALL_RESULT: CallResult = {
  outcome: "CALL_PICKUP",
  outcomeReason: "",
  response: "",
  lostReason: "",
  nextDate: "",
  notes: "",
};

const isDeclined = (r: CallResult) =>
  r.outcome === "LEAD_DECLINE" || (r.outcome === "CALL_PICKUP" && r.response === "NOT_INTERESTED");
const allowsNextDate = (r: CallResult) => !isDeclined(r) && r.outcome !== "NUMBER_DOES_NOT_EXIST";
const needsNextDate = (r: CallResult) => r.outcome === "CALL_PICKUP" && r.response === "CALL_LATER";

/** What still has to be filled in, or null when the result can be saved. */
export function callResultError(r: CallResult): string | null {
  if (r.outcome === "OTHER" && !r.outcomeReason.trim()) return "Outcome reason is required for Other";
  if (r.outcome === "CALL_PICKUP" && !r.response) return "Select the lead's response";
  if (isDeclined(r) && !r.lostReason.trim()) return "Enter why the lead is not interested";
  if (needsNextDate(r) && !r.nextDate) return "Select when to call the lead again";
  if (allowsNextDate(r) && r.nextDate && new Date(r.nextDate).getTime() <= Date.now())
    return "Please select a future date & time";
  return null;
}

export function callResultBody(r: CallResult): Record<string, unknown> {
  const pickedUp = r.outcome === "CALL_PICKUP";
  return {
    action: "COMPLETE",
    callOutcome: r.outcome,
    ...(r.outcome === "OTHER" ? { outcomeReason: r.outcomeReason.trim() } : {}),
    ...(pickedUp ? { leadResponse: r.response } : {}),
    ...(isDeclined(r) ? { lostReason: r.lostReason.trim() } : {}),
    ...(pickedUp && r.notes.trim() ? { notes: r.notes.trim() } : {}),
    ...(allowsNextDate(r) && r.nextDate ? { nextScheduledAt: new Date(r.nextDate).toISOString() } : {}),
  };
}

export function CallResultFields({
  value,
  onChange,
}: {
  value: CallResult;
  onChange: (next: CallResult) => void;
}) {
  const lists = useLeadOptions();
  const set = (patch: Partial<CallResult>) => onChange({ ...value, ...patch });
  return (
    <>
      <Select
        label="Call Outcome"
        value={value.outcome}
        onChange={(e) => set({ outcome: e.target.value })}
        options={optionChoices(lists?.callResults, CALL_OUTCOMES)}
      />
      {value.outcome === "OTHER" && (
        <Input label="Outcome Reason" required value={value.outcomeReason} onChange={(e) => set({ outcomeReason: e.target.value })} />
      )}
      {value.outcome === "CALL_PICKUP" && (
        <Select
          label="Lead's Response"
          required
          placeholder="Select response"
          value={value.response}
          onChange={(e) => set({ response: e.target.value })}
          options={optionChoices(lists?.responses, RESPONSES)}
        />
      )}
      {isDeclined(value) && (
        <Input
          label="Why is the lead not interested?"
          required
          maxLength={500}
          value={value.lostReason}
          onChange={(e) => set({ lostReason: e.target.value })}
        />
      )}
      {allowsNextDate(value) && (
        <Input
          label={needsNextDate(value) ? "Call Again At" : "Next Follow-up (Optional)"}
          type="datetime-local"
          required={needsNextDate(value)}
          value={value.nextDate}
          onChange={(e) => set({ nextDate: e.target.value })}
        />
      )}
      {value.outcome === "CALL_PICKUP" && (
        <Textarea label="Notes" value={value.notes} onChange={(e) => set({ notes: e.target.value })} />
      )}
    </>
  );
}

/** The result of a finished call, for follow-up cards and lists. */
export function CallResultBadge({ outcome, response }: { outcome?: string | null; response?: string | null }) {
  const lists = useLeadOptions();
  const answer = RESPONSES.find((r) => r.value === response);
  if (answer) return <Badge tone={RESPONSE_TONES[answer.value]}>{optionName(lists?.responses, answer.value, answer.label)}</Badge>;
  const result = CALL_OUTCOMES.find((o) => o.value === outcome);
  return result ? <Badge>{optionName(lists?.callResults, result.value, result.label)}</Badge> : null;
}

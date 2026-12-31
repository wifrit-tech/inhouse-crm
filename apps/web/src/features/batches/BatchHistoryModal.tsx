"use client";

import React, { useCallback } from "react";
import { Modal } from "@/components/ui/Modal";
import { batchesApi, type BatchQuery } from "@/lib/api";
import type { BatchRecord } from "@/lib/types";
import { HistoryList } from "./HistoryList";
import { batchLabel, calendarDay } from "./types";

type Value = string | number | null;
interface BatchHistoryEntry {
  id: string;
  createdAt: string;
  actor: string | null;
  action: string;
  details: { changes?: Array<{ field: string; from: Value; to: Value }>; from?: string | null; to?: string | null; student?: string | null } | null;
}

const FIELDS: Record<string, string> = {
  batchNo: "Batch No", name: "Batch Name", college: "University/College", departureDate: "Batch Date",
  flyStatus: "Fly Status", destination: "Destination", capacity: "Capacity",
};
const shown = (field: string, value: Value) => {
  if (value === null || value === "") return "empty";
  if (field === "departureDate") return calendarDay(String(value));
  if (field === "flyStatus") return value === "FLY" ? "Fly" : "Not Fly";
  return String(value);
};

function describe({ action, details }: BatchHistoryEntry) {
  const student = details?.student ?? "A student";
  switch (action) {
    case "batch.created": return "Batch created";
    case "batch.manager_changed": return <>Who Manage changed from <b>{details?.from ?? "not set"}</b> to <b>{details?.to ?? "not set"}</b></>;
    case "batch.student_added": return <><b>{student}</b> added to the batch</>;
    case "batch.luggage_added": return <>Luggage added for <b>{student}</b></>;
    case "batch.student_removed": return <><b>{student}</b> removed from the batch</>;
    case "batch.updated":
      return (
        <>
          Batch updated
          <ul className="mt-1 text-xs text-ink-secondary">
            {(details?.changes ?? []).map(({ field, from, to }) => <li key={field}>{FIELDS[field] ?? field}: {shown(field, from)} → {shown(field, to)}</li>)}
          </ul>
        </>
      );
    default: return "Batch changed";
  }
}

export function BatchHistoryModal({ batch, onClose }: { batch: BatchRecord; onClose: () => void }) {
  const fetchPage = useCallback((query: BatchQuery) => batchesApi.history(batch.id, query), [batch.id]);
  return (
    <Modal open size="lg" title="Batch History" subtitle={batchLabel(batch)} onClose={onClose}>
      <HistoryList fetchPage={fetchPage} describe={describe} />
    </Modal>
  );
}

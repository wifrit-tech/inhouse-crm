"use client";

import React, { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Tabs } from "@/components/ui/Tabs";
import type { BatchRecord } from "@/lib/types";
import { AddStudentsModal } from "./AddStudentsModal";
import { BatchStudentsTable } from "./BatchStudentsTable";
import { batchLabel, calendarDay, type BatchReference } from "./types";

/** Add / Remove Students for one batch. */
export function ManageStudentsModal({ batch, reference, onClose, onChanged }: {
  batch: BatchRecord;
  reference: BatchReference;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [list, setList] = useState<"assigned" | "final">("assigned");
  const [adding, setAdding] = useState(false);

  // One popup at a time, so Escape closes only the one in front.
  if (adding)
    return (
      <AddStudentsModal
        initialBatchId={batch.id}
        reference={reference}
        onClose={() => setAdding(false)}
        onAdded={() => {
          setAdding(false);
          onChanged();
        }}
      />
    );
  return (
    <Modal open size="xl" title={`Students in ${batchLabel(batch)}`} subtitle={`${batch.college ?? "No college"} · ${calendarDay(batch.departureDate)}`} onClose={onClose}>
      <Tabs
        items={[{ id: "assigned", label: "Assign List" }, { id: "final", label: "Final List" }]}
        active={list}
        onChange={(id) => setList(id as typeof list)}
      />
      <div className="mt-4">
        <BatchStudentsTable key={list} list={list} batchId={batch.id} reference={reference} onAdd={() => setAdding(true)} onChanged={onChanged} />
      </div>
    </Modal>
  );
}

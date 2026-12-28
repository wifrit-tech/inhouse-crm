"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { BatchFormModal } from "@/features/batches/BatchFormModal";
import { useBatchReference } from "@/features/batches/hooks";
import { batchLabel, calendarDay } from "@/features/batches/types";
import { batchesApi } from "@/lib/api";
import type { StudentDetail } from "@/lib/types";

/** Organization Admin only. The API checks this too. */
export function BatchPanel({ studentId, collegeId, batch, onChanged }: {
  studentId: string;
  /** A student can join only batches of a college they applied to. */
  collegeId: string;
  batch: StudentDetail["batch"];
  onChanged: () => void;
}) {
  const toast = useToast();
  const currentId = batch?.id || "";
  const { reference, reload } = useBatchReference();
  const [selectedId, setSelectedId] = useState(currentId);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSelectedId(currentId); }, [currentId]);

  const batches = reference.batches.filter((item) => item.collegeId === collegeId || item.id === currentId);

  const save = async (batchId: string | null) => {
    setBusy(true);
    try {
      await batchesApi.setForStudent(studentId, batchId);
      toast.success(batchId ? "Batch saved" : "Student removed from the batch");
      if (!batchId) setSelectedId("");
      onChanged();
    } catch (err) {
      toast.error("Batch was not saved", err instanceof Error ? err.message : "Please try again.");
    } finally {
      await reload();
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-secondary">
        Current batch: <span className="font-medium text-ink">{batch?.name ? `${batchLabel({ batchNo: batch.batchNo ?? null, name: batch.name })} · ${calendarDay(batch.departureDate)}` : "None"}</span>
      </p>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-borderline bg-slate-50/70 p-4">
        <div className="min-w-[220px] flex-1">
          <Select
            label="Batch"
            aria-label="Batch"
            placeholder={batches.length ? "Select batch…" : "No batches for this college yet"}
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            options={batches.map((item) => ({
              value: item.id,
              label: `${batchLabel(item)} · ${calendarDay(item.departureDate)} (${item.studentCount}${item.capacity ? `/${item.capacity}` : ""}${item.capacity && item.studentCount >= item.capacity ? ", full" : ""})`,
            }))}
          />
        </div>
        <Button size="sm" loading={busy} disabled={!selectedId || selectedId === currentId} onClick={() => save(selectedId)}>
          {currentId ? "Change Batch" : "Assign Batch"}
        </Button>
        {currentId && <Button size="sm" variant="danger" disabled={busy} onClick={() => save(null)}>Remove</Button>}
      </div>
      <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>New Batch</Button>
      {adding && (
        <BatchFormModal
          batch={null}
          defaultCollegeId={collegeId}
          reference={reference}
          isAdmin
          onClose={() => setAdding(false)}
          onSaved={(created) => {
            setAdding(false);
            void reload().then(() => setSelectedId(created.id));
          }}
        />
      )}
    </div>
  );
}

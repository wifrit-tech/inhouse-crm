"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate } from "@/lib/cn";
import type { BatchRecord, StudentDetail } from "@/lib/types";

const emptyBatch = { name: "", destination: "", departureDate: "", capacity: "" };

/** Organization Admin only. The API checks this too. */
export function BatchPanel({ studentId, batch, onChanged }: {
  studentId: string;
  batch: StudentDetail["batch"];
  onChanged: () => void;
}) {
  const toast = useToast();
  const currentId = batch?.id || "";
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [selectedId, setSelectedId] = useState(currentId);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(emptyBatch);
  const [busy, setBusy] = useState(false);

  const loadBatches = useCallback(async () => {
    try {
      setBatches(unwrapList<BatchRecord>(await batchesApi.list()).items);
    } catch (err) {
      toast.error("Could not load batches", err instanceof Error ? err.message : "Please try again.");
    }
  }, [toast]);
  useEffect(() => { void loadBatches(); }, [loadBatches]);
  useEffect(() => { setSelectedId(currentId); }, [currentId]);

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
      await loadBatches();
      setBusy(false);
    }
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const created = unwrapData<BatchRecord>(await batchesApi.create({
        name: draft.name.trim(),
        destination: draft.destination.trim(),
        departureDate: draft.departureDate,
        capacity: Number(draft.capacity),
      }));
      toast.success("Batch created", "Choose Save to put this student in it.");
      setDraft(emptyBatch);
      setAdding(false);
      await loadBatches();
      setSelectedId(created.id);
    } catch (err) {
      toast.error("Batch was not created", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-secondary">
        Current batch: <span className="font-medium text-ink">{batch?.name ? `${batch.name} · ${batch.destination} · departs ${formatDate(batch.departureDate)}` : "None"}</span>
      </p>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-borderline bg-slate-50/70 p-4">
        <div className="min-w-[220px] flex-1">
          <Select
            label="Batch"
            aria-label="Batch"
            placeholder={batches.length ? "Select batch…" : "No batches yet"}
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            options={batches.map((item) => ({
              value: item.id,
              label: `${item.name} · ${item.destination} · ${formatDate(item.departureDate)} (${item.studentCount}/${item.capacity}${item.studentCount >= item.capacity ? ", full" : ""})`,
            }))}
          />
        </div>
        <Button size="sm" loading={busy} disabled={!selectedId || selectedId === currentId} onClick={() => save(selectedId)}>
          {currentId ? "Change Batch" : "Assign Batch"}
        </Button>
        {currentId && <Button size="sm" variant="danger" disabled={busy} onClick={() => save(null)}>Remove</Button>}
      </div>

      {adding ? (
        <form onSubmit={create} className="space-y-3 rounded-xl border border-borderline p-4">
          <h3 className="text-sm font-semibold text-ink">New Batch</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Batch Name" required maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <Input label="Destination" required maxLength={120} value={draft.destination} onChange={(e) => setDraft({ ...draft, destination: e.target.value })} />
            <Input label="Departure Date" type="date" required value={draft.departureDate} onChange={(e) => setDraft({ ...draft, departureDate: e.target.value })} />
            <Input label="Capacity" type="number" required min={1} max={1000} step={1} value={draft.capacity} onChange={(e) => setDraft({ ...draft, capacity: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={busy}>Create Batch</Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>New Batch</Button>
      )}
    </div>
  );
}

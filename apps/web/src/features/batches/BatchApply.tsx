"use client";

import React, { useState } from "react";
import { UserMinus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi, type BatchQuery } from "@/lib/api";
import { canUseBatches } from "@/lib/nav-access";
import { MAX_STUDENTS } from "./AddStudentsModal";
import { BatchFilters } from "./BatchFilters";
import { BatchTableToolbar, type BatchColumn } from "./BatchTableToolbar";
import { applyColumns, numberColumn } from "./columns";
import { useBatchList, useBatchReference, useSelection } from "./hooks";
import { RemoveStudentsConfirm } from "./RemoveStudentsConfirm";
import { batchLabel, calendarDay, errorText, type BatchStudentRow } from "./types";

const fetchPage = (query: BatchQuery) => batchesApi.students("apply", query);
const isUnassigned = ({ batchId }: BatchStudentRow) => !batchId;

export function BatchApply() {
  const toast = useToast();
  const auth = useAuth();
  const canRemove = canUseBatches(auth, "batches:remove-students");
  const { reference, reload: reloadReference } = useBatchReference();
  const list = useBatchList<BatchStudentRow>(fetchPage);
  const selection = useSelection(list.rows, ({ studentId }) => studentId, isUnassigned);
  const [hidden, setHidden] = useState<string[]>([]);
  const [batchId, setBatchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<BatchStudentRow[]>([]);

  // Only batches of a college that every selected student has applied to.
  const batches = reference.batches.filter(({ collegeId }) => collegeId && selection.items.every(({ collegeIds }) => collegeIds.includes(collegeId)));
  const batch = batches.find(({ id }) => id === batchId);

  const refresh = () => {
    selection.clear();
    void list.reload();
    void reloadReference();
  };
  const apply = async () => {
    if (!batch) return;
    setBusy(true);
    try {
      await batchesApi.addStudents(batch.id, selection.ids);
      toast.success(`${selection.ids.length} ${selection.ids.length === 1 ? "student" : "students"} added to ${batchLabel(batch)}`);
      setBatchId("");
      refresh();
    } catch (error) {
      toast.error("The batch was not applied", errorText(error));
      void list.reload();
      void reloadReference();
    } finally {
      setBusy(false);
    }
  };

  const columns: BatchColumn<BatchStudentRow>[] = [
    numberColumn(list.page, list.pageSize),
    ...applyColumns,
    ...(canRemove
      ? [{
          key: "actions",
          header: "Actions",
          fixed: true,
          render: (row: BatchStudentRow) => row.batchId
            ? <Button size="sm" variant="danger" icon={<UserMinus className="h-3.5 w-3.5" />} onClick={() => setRemoving([row])}>Remove</Button>
            : "—",
        }]
      : []),
  ];

  return (
    <>
      <PageHeader title="Batch Apply" subtitle="Select students who are not in a batch, choose a batch, then apply." />
      <BatchFilters list="apply" values={list.filters} onChange={list.setFilters} reference={reference} />

      <div className="mb-4 flex flex-col gap-3 rounded-card border border-borderline bg-white p-3 shadow-card sm:flex-row sm:items-end">
        <MultiSelect
          single
          required
          label="Batch"
          className="w-full sm:max-w-sm"
          placeholder={selection.ids.length ? (batches.length ? "Select batch…" : "No batch fits all selected students") : "Select students first"}
          disabled={!selection.ids.length}
          options={batches.map((item) => ({
            value: item.id,
            label: batchLabel(item),
            hint: `${calendarDay(item.departureDate)} · ${item.studentCount}${item.capacity ? ` / ${item.capacity}` : ""} students`,
          }))}
          values={batch ? [batch.id] : []}
          onChange={([id]) => setBatchId(id ?? "")}
        />
        <Button loading={busy} disabled={!batch || !selection.ids.length || selection.ids.length > MAX_STUDENTS} onClick={apply}>Apply</Button>
        <p className="text-sm text-ink-secondary sm:pb-2">
          <span className="font-medium text-ink">{selection.ids.length}</span> selected
          {selection.ids.length > MAX_STUDENTS && <span className="ml-2 text-rose-600">Apply up to {MAX_STUDENTS} at a time.</span>}
          {selection.ids.length > 0 && <button type="button" onClick={selection.clear} className="ml-3 text-xs font-medium text-brand hover:underline">Clear selection</button>}
        </p>
      </div>

      <BatchTableToolbar list="apply" columns={columns} hidden={hidden} onHidden={setHidden} conditions={list.conditions} total={list.total} canExport={canUseBatches(auth, "batches:export")} />
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        selectable
        isRowSelectable={isUnassigned}
        selectedIds={selection.ids}
        onToggleRow={selection.toggle}
        onToggleAll={selection.toggleAll}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle="No students found"
        emptyDescription="Paid students with a college application appear here."
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
      {removing.length > 0 && (
        <RemoveStudentsConfirm
          students={removing}
          onClose={() => setRemoving([])}
          onRemoved={() => {
            setRemoving([]);
            refresh();
          }}
        />
      )}
    </>
  );
}

"use client";

import React, { useCallback, useState } from "react";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Modal } from "@/components/ui/Modal";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi, type BatchQuery } from "@/lib/api";
import { BatchFilters } from "./BatchFilters";
import { applyColumns, eligibleVisaColumn } from "./columns";
import { useBatchList, useSelection } from "./hooks";
import { batchLabel, calendarDay, errorText, type BatchReference, type BatchStudentRow } from "./types";

/** The API accepts this many students at once. */
export const MAX_STUDENTS = 100;
const SHOWN = ["registrationId", "fullName", "fatherName", "phone", "counsellor", "source", "branch", "college"];
const columns = [...applyColumns.filter(({ key }) => SHOWN.includes(key)), eligibleVisaColumn];
const canJoin = ({ blockedReason }: BatchStudentRow) => !blockedReason;

/**
 * Shows paid students with an application to the batch's college who are not in any batch. Those whose visa does not
 * allow this batch cannot be selected, and their row says why.
 */
export function AddStudentsModal({ initialBatchId = "", reference, onClose, onAdded }: {
  /** Empty lets the user choose the batch first. */
  initialBatchId?: string;
  reference: BatchReference;
  onClose: () => void;
  onAdded: () => void;
}) {
  const toast = useToast();
  const [batchId, setBatchId] = useState(initialBatchId);
  const [busy, setBusy] = useState(false);
  const batch = reference.batches.find(({ id }) => id === batchId);
  const fetchPage = useCallback((query: BatchQuery) => batchesApi.eligibleStudents(batchId, query), [batchId]);
  const list = useBatchList<BatchStudentRow>(fetchPage, Boolean(batchId));
  const selection = useSelection(list.rows, ({ studentId }) => studentId, canJoin);
  const places = batch?.capacity ? Math.max(0, batch.capacity - batch.studentCount) : null;
  const limit = Math.min(places ?? MAX_STUDENTS, MAX_STUDENTS);
  const tooMany = selection.ids.length > limit;

  const add = async () => {
    setBusy(true);
    try {
      await batchesApi.addStudents(batchId, selection.ids);
      toast.success(selection.ids.length === 1 ? "Student added to the batch" : `${selection.ids.length} students added to the batch`);
      onAdded();
    } catch (error) {
      toast.error("Students were not added", errorText(error));
      void list.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="xl"
      title="Add Students"
      subtitle={batch ? `${batchLabel(batch)} · ${calendarDay(batch.departureDate)}${places === null ? "" : ` · ${places} places left`}` : "Choose a batch first."}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-sm font-medium text-ink">
            {selection.ids.length} selected
            {tooMany && <span className="ml-2 text-xs text-rose-600">{places !== null && places < MAX_STUDENTS ? `Only ${places} places are left.` : `Add up to ${MAX_STUDENTS} at a time.`}</span>}
          </span>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!selection.ids.length || tooMany} onClick={add}>Add Students</Button>
        </>
      }
    >
      {!initialBatchId && (
        <MultiSelect
          single
          required
          label="Batch"
          placeholder="Select batch…"
          className="mb-4"
          options={reference.batches.filter(({ collegeId }) => collegeId).map((item) => ({ value: item.id, label: batchLabel(item), hint: calendarDay(item.departureDate) }))}
          values={batchId ? [batchId] : []}
          onChange={([id]) => {
            setBatchId(id ?? "");
            selection.clear();
          }}
        />
      )}
      {batchId ? (
        <>
          <BatchFilters list="eligible" values={list.filters} onChange={list.setFilters} reference={reference} />
          <DataTable
            columns={columns}
            rows={list.rows}
            rowKey={({ studentId }) => studentId}
            loading={list.loading}
            selectable
            isRowSelectable={canJoin}
            selectedIds={selection.ids}
            onToggleRow={selection.toggle}
            onToggleAll={selection.toggleAll}
            sort={list.sort}
            onSort={list.toggleSort}
            emptyTitle="No students to add"
            emptyDescription="Only paid students with an application to this batch's college, who are not in another batch, appear here."
          />
          <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
        </>
      ) : (
        <p className="py-10 text-center text-sm text-ink-muted">Choose a batch to see the students who can join it.</p>
      )}
    </Modal>
  );
}

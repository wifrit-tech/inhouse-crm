"use client";

import React, { useCallback, useState } from "react";
import { UserMinus, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { batchesApi, type BatchQuery } from "@/lib/api";
import { canUseBatches } from "@/lib/nav-access";
import { BatchFilters } from "./BatchFilters";
import { BatchTableToolbar, type BatchColumn } from "./BatchTableToolbar";
import { numberColumn, travelColumns } from "./columns";
import { useBatchList, useSelection } from "./hooks";
import { RemoveStudentsConfirm } from "./RemoveStudentsConfirm";
import type { BatchReference, BatchStudentRow } from "./types";

/** The Assign List or the Final List, for every batch or for one. */
export function BatchStudentsTable({ list: name, batchId, reference, onAdd, onChanged, refreshKey = 0 }: {
  list: "assigned" | "final";
  batchId?: string;
  reference: BatchReference;
  onAdd: () => void;
  onChanged: () => void;
  /** Changes when students were added elsewhere on the page. */
  refreshKey?: number;
}) {
  const auth = useAuth();
  const canAdd = canUseBatches(auth, "batches:add-students");
  const canRemove = canUseBatches(auth, "batches:remove-students");
  const [hidden, setHidden] = useState<string[]>([]);
  const [removing, setRemoving] = useState<BatchStudentRow[]>([]);
  const fetchPage = useCallback(
    (query: BatchQuery) => batchesApi.students(name, batchId ? { ...query, batchIds: batchId } : query),
    // refreshKey is not used inside, but a new value must load the list again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name, batchId, refreshKey],
  );
  const list = useBatchList<BatchStudentRow>(fetchPage);
  const selection = useSelection(list.rows, ({ studentId }) => studentId);

  const columns: BatchColumn<BatchStudentRow>[] = [
    numberColumn(list.page, list.pageSize),
    ...travelColumns,
    ...(canRemove
      ? [{
          key: "actions",
          header: "Actions",
          fixed: true,
          render: (row: BatchStudentRow) => <Button size="sm" variant="danger" icon={<UserMinus className="h-3.5 w-3.5" />} onClick={() => setRemoving([row])}>Remove</Button>,
        }]
      : []),
  ];

  return (
    <>
      <BatchFilters list={name} values={list.filters} onChange={list.setFilters} reference={reference} singleBatch={Boolean(batchId)} />
      <BatchTableToolbar
        list={name}
        columns={columns}
        hidden={hidden}
        onHidden={setHidden}
        conditions={batchId ? { ...list.conditions, batchIds: batchId } : list.conditions}
        total={list.total}
        canExport={canUseBatches(auth, "batches:export")}
      >
        {canAdd && <Button size="sm" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={onAdd}>Add Students</Button>}
        {canRemove && selection.ids.length > 0 && (
          <Button size="sm" variant="danger" icon={<UserMinus className="h-3.5 w-3.5" />} onClick={() => setRemoving(selection.items)}>
            Remove {selection.ids.length} Selected
          </Button>
        )}
      </BatchTableToolbar>
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        headerTone={name === "final" ? "green" : "default"}
        alignRows
        selectable={canRemove}
        selectedIds={selection.ids}
        onToggleRow={selection.toggle}
        onToggleAll={selection.toggleAll}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle="No students found"
        emptyDescription={name === "final"
          ? "Students appear here when the invitation and visa are received and the flight ticket is booked."
          : "Students in a batch appear here until the invitation, visa and flight ticket are all complete."}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
      {removing.length > 0 && (
        <RemoveStudentsConfirm
          students={removing}
          onClose={() => setRemoving([])}
          onRemoved={() => {
            setRemoving([]);
            selection.clear();
            void list.reload();
            onChanged();
          }}
        />
      )}
    </>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo } from "react";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useSelection, useServerList } from "@/features/batches/hooks";
import { examBatchesApi, type BatchQuery } from "@/lib/api";
import { filterQuery, type ExamStudentRow, type ExamType } from "./types";

/** The API accepts this many students at once. */
export const MAX_STUDENTS = 100;
const NO_FILTERS = { search: "" };

const columns: Column<ExamStudentRow>[] = [
  { key: "registrationId", header: "Student ID", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
  { key: "fullName", header: "Student Name", render: (r) => <span className="font-medium text-ink">{r.fullName}</span> },
  { key: "phone", header: "Mobile", render: (r) => r.phone },
  { key: "college", header: "College", render: (r) => r.college },
];

/** Students whose translation is received and who have no coming or passed exam of this type. */
export function StudentPicker({ type, onSelect }: { type: ExamType; onSelect: (applicationIds: string[]) => void }) {
  const fetchPage = useCallback((query: BatchQuery) => examBatchesApi.eligible(type, query), [type]);
  const list = useServerList<ExamStudentRow, typeof NO_FILTERS>(fetchPage, NO_FILTERS, filterQuery);
  const selection = useSelection(list.rows, ({ applicationId }) => applicationId);
  const selected = selection.ids.join();
  const ids = useMemo(() => (selected ? selected.split(",") : []), [selected]);
  useEffect(() => onSelect(ids), [ids, onSelect]);

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div className="w-full max-w-xs">
          <Input label="Students" placeholder="Search name, mobile or college…" value={list.filters.search} onChange={(event) => list.setFilters({ search: event.target.value })} />
        </div>
        <span className="pb-2 text-sm font-medium text-ink">
          {ids.length} selected
          {ids.length > MAX_STUDENTS && <span className="ml-2 text-xs text-rose-600">Select up to {MAX_STUDENTS} at a time.</span>}
        </span>
      </div>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={({ applicationId }) => applicationId}
        loading={list.loading}
        selectable
        selectedIds={selection.ids}
        onToggleRow={selection.toggle}
        onToggleAll={selection.toggleAll}
        emptyTitle="No students to add"
        emptyDescription="Students appear here when their translation is marked Received."
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </div>
  );
}

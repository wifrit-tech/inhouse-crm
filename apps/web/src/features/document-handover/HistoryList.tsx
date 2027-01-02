"use client";

import React, { useCallback, useMemo, useState } from "react";
import { HANDOVER_RELATION_LABELS, HARD_COPY_LABELS } from "@crm/shared/hard-copies";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { DateInput } from "@/components/ui/DateInput";
import { Input } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useBatchList } from "@/features/batches/hooks";
import { calendarDay, EMPTY_FILTERS } from "@/features/batches/types";
import type { BatchQuery } from "@/lib/api";
import { ReceiptButton } from "./ReceiptButton";
import { handoverApi, type HandoverReference, type HandoverRow } from "./types";
import { named } from "./WithUsList";

const COLUMNS: Column<HandoverRow>[] = [
  { key: "receiptNo", header: "Receipt No", className: "whitespace-nowrap", render: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
  { key: "handedOverOn", header: "Date", className: "whitespace-nowrap", render: (r) => calendarDay(r.handedOverOn) },
  { key: "registrationId", header: "Student ID", className: "whitespace-nowrap", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
  { key: "studentName", header: "Student Name", render: (r) => <span className="font-medium">{r.studentName}</span> },
  { key: "branch", header: "Branch", render: (r) => r.branch },
  { key: "documents", header: "Documents", render: (r) => <div className="min-w-40">{r.documents.map((document) => HARD_COPY_LABELS[document]).join(", ")}</div> },
  { key: "parent", header: "Signed By Parent", render: (r) => <div className="min-w-28">{r.parentName}<p className="text-xs text-ink-muted">{HANDOVER_RELATION_LABELS[r.parentRelation]}</p></div> },
  { key: "staffName", header: "Handed Over By", render: (r) => r.staffName },
  { key: "actions", header: "Receipt", render: (r) => <ReceiptButton handover={r} /> },
];

/** Every handover, newest first. Nothing here can be changed. */
export function HistoryList({ reference }: { reference: HandoverReference | null }) {
  const [days, setDays] = useState({ from: "", to: "" });
  const [failed, setFailed] = useState(false);
  const chosen = useMemo(() => ({ ...(days.from ? { from: days.from } : {}), ...(days.to ? { to: days.to } : {}) }), [days]);
  const fetchPage = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await handoverApi.history({ ...query, ...chosen });
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [chosen]);
  const list = useBatchList<HandoverRow>(fetchPage), { filters, setFilters } = list;
  const filtered = Boolean(filters.search || filters.branchIds.length || days.from || days.to);
  const change = (values: Partial<typeof days>) => {
    setDays((current) => ({ ...current, ...values }));
    list.setPage(1);
  };
  return (
    <>
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input label="Search" type="search" maxLength={100} placeholder="Receipt number, name, student ID or mobile" value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} />
          <MultiSelect label="Branch" placeholder="All branches" options={named(reference?.branches)} values={filters.branchIds} onChange={(branchIds) => setFilters({ ...filters, branchIds })} />
          <DateInput label="From" value={days.from} onChange={(from) => change({ from })} />
          <DateInput label="To" value={days.to} onChange={(to) => change({ to })} />
        </div>
        {filtered && <Button size="sm" variant="ghost" className="mt-3" onClick={() => { setFilters(EMPTY_FILTERS); change({ from: "", to: "" }); }}>Clear filters</Button>}
      </Card>
      <DataTable
        columns={COLUMNS.map((column) => ({ ...column, className: `px-2.5 ${column.className ?? ""}` }))}
        rows={list.rows}
        rowKey={({ handoverId }) => handoverId}
        loading={list.loading}
        emptyTitle={failed ? "The list could not be loaded" : filtered ? "No handovers found" : "No handovers yet"}
        emptyDescription={failed ? "Check your connection. The list tries again on its own every few seconds." : filtered ? "Change the filters and try again." : "Handovers appear here after documents are given back."}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

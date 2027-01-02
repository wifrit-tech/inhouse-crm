"use client";

import React, { useCallback, useState } from "react";
import { HARD_COPY_DOCUMENTS, HARD_COPY_LABELS } from "@crm/shared/hard-copies";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useBatchList } from "@/features/batches/hooks";
import { calendarDay, EMPTY_FILTERS } from "@/features/batches/types";
import { personColumns } from "@/features/consultancy/columns";
import type { HardCopyRow } from "@/features/hard-copies/types";
import type { BatchQuery } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { canUseHandovers } from "@/lib/nav-access";
import { GiveModal } from "./GiveModal";
import { handoverApi, type HandoverReference } from "./types";

export const named = (items: Array<{ id: string; name: string }> = []) => items.map(({ id, name }) => ({ value: id, label: name }));

const COLUMNS: Column<HardCopyRow>[] = [
  personColumns.registrationId,
  { ...personColumns.fullName, render: (r) => <span className="font-medium">{r.fullName}{r.cancelled && <Badge tone="rose" className="ml-2">Cancelled</Badge>}</span> },
  personColumns.fatherName,
  personColumns.phone,
  personColumns.branch,
  { key: "status", header: "Status", render: () => <Badge tone="emerald">Hard Copy Received</Badge> },
  { key: "lastReceivedOn", header: "Received Date", sortKey: "lastReceivedOn", className: "whitespace-nowrap", render: (r) => calendarDay(r.lastReceivedOn) },
  {
    key: "received",
    header: "Documents",
    sortKey: "received",
    render: (r) => (
      <div className="min-w-32">
        <span className="font-medium">{r.received}/{HARD_COPY_DOCUMENTS.length}</span>
        <p className="mt-0.5 text-xs text-ink-muted">{HARD_COPY_DOCUMENTS.filter((document) => r.documents[document]).map((document) => HARD_COPY_LABELS[document]).join(", ")}</p>
      </div>
    ),
  },
  { key: "rack", header: "Rack", sortKey: "rack", render: (r) => r.rack ?? <span className="text-ink-muted">Rack not set</span> },
];

/** Students with at least one document with us, and the button to give them back. */
export function WithUsList({ reference, onTotal }: { reference: HandoverReference | null; onTotal: (total: number) => void }) {
  const canGive = canUseHandovers(useAuth(), "document-handovers:manage");
  const [rackIds, setRackIds] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<HardCopyRow | null>(null);
  const fetchPage = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await handoverApi.withUs({ ...query, ...(rackIds.length ? { rackIds: rackIds.join(",") } : {}) });
      onTotal(Number(unwrapList(reply).meta?.total ?? 0));
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [onTotal, rackIds]);
  const list = useBatchList<HardCopyRow>(fetchPage), { filters, setFilters } = list;
  const filtered = Boolean(filters.search || filters.branchIds.length || rackIds.length);
  const columns: Column<HardCopyRow>[] = [
    ...COLUMNS,
    { key: "actions", header: "Actions", render: (r) => <Button size="sm" variant={canGive ? "primary" : "secondary"} aria-label={`${canGive ? "Give documents of" : "View"} ${r.fullName}`} onClick={() => setOpen(r)}>{canGive ? "Give" : "View"}</Button> },
  ];
  return (
    <>
      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input label="Search Student" type="search" maxLength={100} placeholder="Name, father name, student ID or mobile" value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} />
          <MultiSelect label="Branch" placeholder="All branches" options={named(reference?.branches)} values={filters.branchIds} onChange={(branchIds) => setFilters({ ...filters, branchIds })} />
          <MultiSelect label="Rack" placeholder="All racks" options={named(reference?.racks)} values={rackIds} onChange={(ids) => { setRackIds(ids); list.setPage(1); }} />
        </div>
        {filtered && <Button size="sm" variant="ghost" className="mt-3" onClick={() => { setFilters(EMPTY_FILTERS); setRackIds([]); }}>Clear filters</Button>}
      </Card>
      <DataTable
        columns={columns.map((column) => ({ ...column, className: `px-2.5 ${column.className ?? ""}` }))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle={failed ? "The list could not be loaded" : filtered ? "No students found" : "No documents are with us"}
        emptyDescription={failed ? "Check your connection. The list tries again on its own every few seconds." : filtered ? "Change the filters and try again." : "Students appear here after their documents are received in Hard Copy."}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
      {open && <GiveModal studentId={open.studentId} name={open.fullName} canGive={canGive} onClose={() => setOpen(null)} onSaved={() => void list.reload()} />}
    </>
  );
}

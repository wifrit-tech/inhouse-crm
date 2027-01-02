"use client";

import React, { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { HANDOVER_STATUS_LABELS, HANDOVER_STATUSES, type HandoverStatus } from "@crm/shared/hard-copies";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Column } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useBatchList } from "@/features/batches/hooks";
import { calendarDay, EMPTY_FILTERS } from "@/features/batches/types";
import { personColumns } from "@/features/consultancy/columns";
import { FilterPanel } from "@/features/hard-copies/FilterPanel";
import { named } from "@/features/hard-copies/HardCopyFilters";
import { PaperProgress, papersOf } from "@/features/hard-copies/PaperProgress";
import { CardTitle, ResponsiveList } from "@/features/hard-copies/ResponsiveList";
import type { HardCopyRow } from "@/features/hard-copies/types";
import type { BatchQuery } from "@/lib/api";
import { canUseHandovers } from "@/lib/nav-access";
import { GiveModal } from "./GiveModal";
import { handoverApi, type HandoverReference } from "./types";

const COLUMNS: Column<HardCopyRow>[] = [
  personColumns.registrationId,
  { ...personColumns.fullName, render: (r) => <span className="font-medium">{r.fullName}{r.cancelled && <Badge tone="rose" className="ml-2">Cancelled</Badge>}</span> },
  personColumns.fatherName,
  personColumns.phone,
  personColumns.branch,
  { key: "lastReceivedOn", header: "Received Date", sortKey: "lastReceivedOn", className: "whitespace-nowrap", render: (r) => calendarDay(r.lastReceivedOn) },
  { key: "received", header: "Documents", sortKey: "received", render: (r) => <PaperProgress withUs={papersOf(r.documents)} /> },
  { key: "rack", header: "Rack", sortKey: "rack", render: (r) => r.rack ?? <span className="text-ink-muted">Rack not set</span> },
];

const STATUSES = HANDOVER_STATUSES.map((value) => ({ value, label: HANDOVER_STATUS_LABELS[value] }));

/** Students whose documents are with us, and the button to give them back. The status is in the address, so a card can open it. */
export function WithUsList({ reference, status, hrefFor, onChanged }: { reference: HandoverReference | null; status: HandoverStatus; hrefFor: (status: HandoverStatus) => string; onChanged: () => void }) {
  const router = useRouter(), canGive = canUseHandovers(useAuth(), "document-handovers:manage");
  const [rackIds, setRackIds] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<HardCopyRow | null>(null);
  const fetchPage = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await handoverApi.withUs({ ...query, status, ...(rackIds.length ? { rackIds: rackIds.join(",") } : {}) });
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [rackIds, status]);
  const list = useBatchList<HardCopyRow>(fetchPage), { filters, setFilters } = list;
  const filtered = Boolean(filters.search || filters.branchIds.length || rackIds.length);
  const giveButton = (r: HardCopyRow, size: "sm" | "lg") => (
    <Button size={size} variant={canGive ? "primary" : "secondary"} className={size === "lg" ? "w-full" : undefined} aria-label={`${canGive ? "Give documents of" : "View"} ${r.fullName}`} onClick={() => setOpen(r)}>{canGive ? "Give" : "View"}</Button>
  );
  const setStatus = (value: HandoverStatus) => {
    router.replace(hrefFor(value), { scroll: false });
    list.setPage(1);
  };
  return (
    <>
      <FilterPanel
        search={filters.search}
        onSearch={(search) => setFilters({ ...filters, search })}
        used={[status === "INCOMPLETE", filters.branchIds.length, rackIds.length].filter(Boolean).length}
        onClear={() => { setFilters(EMPTY_FILTERS); setRackIds([]); if (status === "INCOMPLETE") setStatus("READY"); }}
      >
        <Select label="Status" options={STATUSES} value={status} onChange={(event) => setStatus(event.target.value as HandoverStatus)} />
        <MultiSelect label="Branch" placeholder="All branches" options={named(reference?.branches)} values={filters.branchIds} onChange={(branchIds) => setFilters({ ...filters, branchIds })} />
        <MultiSelect label="Rack" placeholder="All racks" options={named(reference?.racks)} values={rackIds} onChange={(ids) => { setRackIds(ids); list.setPage(1); }} />
      </FilterPanel>
      <ResponsiveList
        columns={[...COLUMNS, { key: "actions", header: "Action", render: (r) => giveButton(r, "sm") }]}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        empty={failed
          ? { title: "The list could not be loaded", description: "Check your connection. The list tries again on its own every few seconds.", action: <Button size="sm" variant="secondary" onClick={() => void list.reload()}>Try Again</Button> }
          : filtered
            ? { title: "No students found", description: "Change the filters and try again." }
            : status === "INCOMPLETE"
              ? { title: "Nobody is incomplete", description: "Students with some documents with us, but not both mandatory ones, appear here." }
              : { title: "Nobody is ready yet", description: "Students appear here when their Passport and 12th Marksheet are received in Hard Copy." }}
        card={(r) => (
          <>
            <CardTitle name={r.fullName} lines={[r.registrationId, r.fatherName && `Father: ${r.fatherName}`, r.phone, r.branch]} badge={r.cancelled && <Badge tone="rose">Cancelled</Badge>} />
            <PaperProgress withUs={papersOf(r.documents)} />
            <p className="text-xs text-ink-secondary">Rack: {r.rack ?? "Rack not set"}. Last received on {calendarDay(r.lastReceivedOn)}.</p>
            {giveButton(r, "lg")}
          </>
        )}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
      {open && <GiveModal studentId={open.studentId} name={open.fullName} canGive={canGive} onClose={() => setOpen(null)} onSaved={() => { void list.reload(); onChanged(); }} />}
    </>
  );
}

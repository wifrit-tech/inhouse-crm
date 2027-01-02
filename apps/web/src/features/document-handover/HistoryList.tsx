"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { HANDOVER_RELATION_LABELS, HARD_COPY_LABELS } from "@crm/shared/hard-copies";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Column } from "@/components/ui/DataTable";
import { DateInput } from "@/components/ui/DateInput";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useBatchList } from "@/features/batches/hooks";
import { calendarDay, EMPTY_FILTERS } from "@/features/batches/types";
import { FilterPanel } from "@/features/hard-copies/FilterPanel";
import { named } from "@/features/hard-copies/HardCopyFilters";
import { CardTitle, ResponsiveList } from "@/features/hard-copies/ResponsiveList";
import type { BatchQuery } from "@/lib/api";
import { ReceiptButton } from "./ReceiptButton";
import { handoverApi, type HandoverReference, type HandoverRow } from "./types";

const documentNames = ({ documents }: HandoverRow) => documents.map((document) => HARD_COPY_LABELS[document]).join(", ");
const COLUMNS: Column<HandoverRow>[] = [
  { key: "receiptNo", header: "Receipt No", className: "whitespace-nowrap", render: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
  { key: "handedOverOn", header: "Date", className: "whitespace-nowrap", render: (r) => calendarDay(r.handedOverOn) },
  { key: "registrationId", header: "Student ID", className: "whitespace-nowrap", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
  { key: "studentName", header: "Student Name", render: (r) => <span className="font-medium">{r.studentName}</span> },
  { key: "branch", header: "Branch", render: (r) => r.branch },
  { key: "documents", header: "Documents", render: (r) => <div className="min-w-40">{documentNames(r)}</div> },
  { key: "parent", header: "Signed By Parent", render: (r) => <div className="min-w-28">{r.parentName}<p className="text-xs text-ink-muted">{HANDOVER_RELATION_LABELS[r.parentRelation]}</p></div> },
  { key: "staffName", header: "Handed Over By", render: (r) => r.staffName },
  { key: "actions", header: "Receipt", render: (r) => <ReceiptButton handover={r} /> },
];

/** Every handover, newest first. Nothing here can be changed. The days are in the address, so a card can open them. */
export function HistoryList({ reference, from, to, hrefFor }: { reference: HandoverReference | null; from: string; to: string; hrefFor: (from: string, to: string) => string }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const chosen = useMemo(() => ({ ...(from ? { from } : {}), ...(to ? { to } : {}) }), [from, to]);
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
  const filtered = Boolean(filters.search || filters.branchIds.length || from || to);
  const change = (first: string, last: string) => {
    router.replace(hrefFor(first, last), { scroll: false });
    list.setPage(1);
  };
  return (
    <>
      <FilterPanel
        search={filters.search}
        onSearch={(search) => setFilters({ ...filters, search })}
        placeholder="Receipt number, name, student ID or mobile"
        used={[filters.branchIds.length, from, to].filter(Boolean).length}
        onClear={() => { setFilters(EMPTY_FILTERS); change("", ""); }}
      >
        <MultiSelect label="Branch" placeholder="All branches" options={named(reference?.branches)} values={filters.branchIds} onChange={(branchIds) => setFilters({ ...filters, branchIds })} />
        <DateInput label="From" value={from} onChange={(value) => change(value, to)} />
        <DateInput label="To" value={to} onChange={(value) => change(from, value)} />
      </FilterPanel>
      <ResponsiveList
        columns={COLUMNS}
        rows={list.rows}
        rowKey={({ handoverId }) => handoverId}
        loading={list.loading}
        empty={failed
          ? { title: "The list could not be loaded", description: "Check your connection. The list tries again on its own every few seconds.", action: <Button size="sm" variant="secondary" onClick={() => void list.reload()}>Try Again</Button> }
          : filtered
            ? { title: "No handovers found", description: "Change the filters and try again." }
            : { title: "No handovers yet", description: "Handovers appear here after documents are given back in Give Documents." }}
        card={(r) => (
          <>
            <CardTitle name={r.studentName} lines={[r.registrationId, r.branch]} badge={<Badge tone="emerald">{calendarDay(r.handedOverOn)}</Badge>} />
            <div className="space-y-0.5 text-xs text-ink-secondary">
              <p className="text-ink">{documentNames(r)}</p>
              <p>Signed by {r.parentName} ({HANDOVER_RELATION_LABELS[r.parentRelation]})</p>
              <p>Handed over by {r.staffName}</p>
              <p className="font-mono">{r.receiptNo}</p>
            </div>
            <ReceiptButton handover={r} size="lg" label="Download Receipt" className="w-full" />
          </>
        )}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

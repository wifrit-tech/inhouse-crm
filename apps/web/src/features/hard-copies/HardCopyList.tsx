"use client";

import React, { useState } from "react";
import Link from "next/link";
import { HARD_COPY_DOCUMENTS, HARD_COPY_LABELS, hardCopyProgress, type HardCopyDocument, type HardCopyStatus } from "@crm/shared/hard-copies";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import type { useBatchList } from "@/features/batches/hooks";
import { calendarDay } from "@/features/batches/types";
import { personColumns, text } from "@/features/consultancy/columns";
import type { BatchQuery } from "@/lib/api";
import { canUseHardCopies } from "@/lib/nav-access";
import { PaperProgress, papersOf } from "./PaperProgress";
import { CardTitle, ResponsiveList } from "./ResponsiveList";
import { hardCopiesApi, type HardCopyRow } from "./types";

/** The mandatory and optional documents, and the day they went back to the student. */
const Progress = ({ row }: { row: HardCopyRow }) => (
  <PaperProgress withUs={papersOf(row.documents)} handedOver={row.handoverComplete}>
    {row.handedOverOn && <p className="mt-1.5 text-emerald-700">Handed over on {calendarDay(row.handedOverOn)}</p>}
  </PaperProgress>
);
const Rack = ({ row }: { row: HardCopyRow }) => (
  <>
    {row.rack ?? <span className="text-ink-muted">{row.received ? "Rack not set" : "—"}</span>}
    {!row.rackMatches && !row.cancelled && <p className="mt-1 text-xs text-amber-700">Does not match the selected college</p>}
  </>
);

const COLUMNS: BatchColumn<HardCopyRow>[] = [
  personColumns.registrationId,
  { ...personColumns.fullName, render: (r) => <span className="font-medium">{r.fullName}{r.cancelled && <Badge tone="rose" className="ml-2">Cancelled</Badge>}</span> },
  personColumns.fatherName,
  { key: "college", header: "College", sortKey: "college", render: (r) => <span className="line-clamp-2 min-w-32">{text(r.college)}</span> },
  personColumns.branch,
  { key: "rack", header: "Rack", sortKey: "rack", render: (r) => <div className="min-w-28"><Rack row={r} /></div> },
  { key: "documents", header: "Documents", sortKey: "mandatory", exportKeys: ["mandatory", "optional"], render: (r) => <Progress row={r} /> },
  { key: "lastReceivedOn", header: "Last Received", sortKey: "lastReceivedOn", className: "whitespace-nowrap", render: (r) => calendarDay(r.lastReceivedOn) },
];
const documentColumn = (document: HardCopyDocument): BatchColumn<HardCopyRow> => ({
  key: document,
  header: HARD_COPY_LABELS[document],
  render: (r) => {
    const receipt = r.documents[document];
    if (!receipt) return <span className="text-ink-muted">—</span>;
    return <div className="whitespace-nowrap">{calendarDay(receipt.receivedOn)}<p className="text-xs text-ink-muted">{text(receipt.by)}</p></div>;
  },
});

/** The list of every page. The report also shows when each document came, who received it, and the export. */
export function HardCopyList({ list, status, report, failed, conditions, base, onOpen }: {
  list: ReturnType<typeof useBatchList<HardCopyRow>>;
  status: HardCopyStatus | "";
  report: boolean;
  failed: boolean;
  conditions: BatchQuery;
  /** The address of the Hard Copy pages in this portal. */
  base: string;
  onOpen: (row: HardCopyRow) => void;
}) {
  const auth = useAuth(), canManage = canUseHardCopies(auth, "hard-copies:manage");
  const [hidden, setHidden] = useState<string[]>([]);
  /** What the row still needs. Everybody else, and cancelled students, only have the details. */
  const open = (r: HardCopyRow, size: "sm" | "lg") => {
    const label = !canManage || r.cancelled ? "View Details" : r.handoverComplete || r.received === HARD_COPY_DOCUMENTS.length ? "Update" : hardCopyProgress(papersOf(r.documents)).complete ? "Add Documents" : "Receive";
    return <Button size={size} variant={label === "Receive" ? "primary" : "secondary"} className={size === "lg" ? "w-full" : undefined} aria-label={`${label}: ${r.fullName}`} onClick={() => onOpen(r)}>{label}</Button>;
  };
  const columns: BatchColumn<HardCopyRow>[] = [
    numberColumn(list.page, list.pageSize),
    ...COLUMNS,
    ...(report ? [personColumns.phone, personColumns.counsellor, ...HARD_COPY_DOCUMENTS.map(documentColumn)] : []),
    { key: "actions", header: "Action", fixed: true, render: (r) => open(r, "sm") },
  ];
  // Everything in `conditions` besides the status and the order is a filter.
  const filtered = Object.entries(conditions).some(([key, value]) => value && !["status", "sort", "order"].includes(key));
  const empty = failed
    ? { title: "The list could not be loaded", description: "Check your connection. The list tries again on its own every few seconds.", action: <Button size="sm" variant="secondary" onClick={() => void list.reload()}>Try Again</Button> }
    : filtered
      ? { title: "No students found", description: "Change the filters and try again." }
      : status === "NOT_RECEIVED"
        ? { title: "Nothing is missing", description: "The mandatory documents of every student are with us." }
        : status === "RECEIVED"
          ? { title: "No student is complete yet", description: "Students move here when their Passport and 12th Marksheet are marked as received.", action: <Link href={`${base}/not-received`} className="text-sm font-medium text-brand hover:underline">Open Not Received</Link> }
          : { title: "No students here", description: status === "CANCELLED" ? "No document of a cancelled student is with us." : "Students appear here after their registration is complete." };
  return (
    <>
      <BatchTableToolbar
        exportFile={{ name: "hard-copy-report", path: hardCopiesApi.exportPath }}
        columns={columns}
        hidden={hidden}
        onHidden={setHidden}
        conditions={conditions}
        total={list.total}
        canExport={report && canUseHardCopies(auth, "hard-copies:export")}
      />
      <ResponsiveList
        columns={columns.filter(({ key }) => !hidden.includes(key))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        empty={empty}
        card={(r) => (
          <>
            <CardTitle name={r.fullName} lines={[r.registrationId, r.fatherName && `Father: ${r.fatherName}`, r.college, r.branch]} badge={r.cancelled && <Badge tone="rose">Cancelled</Badge>} />
            <Progress row={r} />
            {r.received > 0 && <div className="text-xs text-ink-secondary">Rack: <Rack row={r} /><p className="mt-0.5">Last received on {calendarDay(r.lastReceivedOn)}</p></div>}
            {open(r, "lg")}
          </>
        )}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

"use client";

import React, { useState } from "react";
import { HARD_COPY_DOCUMENTS, HARD_COPY_LABELS, type HardCopyDocument, type HardCopyStatus } from "@crm/shared/hard-copies";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import type { useBatchList } from "@/features/batches/hooks";
import { calendarDay } from "@/features/batches/types";
import { personColumns, text } from "@/features/consultancy/columns";
import { emptyText } from "@/features/documents/useDocumentList";
import type { BatchQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { canUseHardCopies } from "@/lib/nav-access";
import { ActionsMenu } from "./ActionsMenu";
import { hardCopiesApi, type HardCopyRow } from "./types";

const TOTAL = HARD_COPY_DOCUMENTS.length;

function Progress({ row }: { row: HardCopyRow }) {
  const missing = HARD_COPY_DOCUMENTS.filter((document) => !row.documents[document]).map((document) => HARD_COPY_LABELS[document]);
  return (
    <div className="min-w-32">
      <Badge tone={row.received >= TOTAL ? "emerald" : row.received ? "amber" : "slate"}>{row.received}/{TOTAL}</Badge>
      {row.handedOverOn && <p className="mt-1 text-xs text-emerald-700">Handed over on {calendarDay(row.handedOverOn)}</p>}
      {missing.length > 0 && missing.length < TOTAL && <p className="mt-1 text-xs text-ink-muted">Missing: {missing.join(", ")}</p>}
    </div>
  );
}

const COLUMNS: BatchColumn<HardCopyRow>[] = [
  personColumns.registrationId,
  { ...personColumns.fullName, render: (r) => <span className="font-medium">{r.fullName}{r.cancelled && <Badge tone="rose" className="ml-2">Cancelled</Badge>}</span> },
  personColumns.fatherName,
  { key: "college", header: "College", sortKey: "college", render: (r) => <span className="line-clamp-2 min-w-32">{text(r.college)}</span> },
  personColumns.branch,
  {
    key: "rack",
    header: "Rack",
    sortKey: "rack",
    render: (r) => (
      <div className="min-w-28">
        {r.rack ?? <span className="text-ink-muted">{r.received ? "Rack not set" : "—"}</span>}
        {!r.rackMatches && !r.cancelled && <p className="mt-1 text-xs text-amber-700">Does not match the selected college</p>}
      </div>
    ),
  },
  { key: "received", header: "Received", sortKey: "received", render: (r) => <Progress row={r} /> },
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

/** The table of every tab. The report also shows when each document came, who received it, and the export. */
export function HardCopyList({ list, status, report, failed, conditions, onOpen }: {
  list: ReturnType<typeof useBatchList<HardCopyRow>>;
  status: HardCopyStatus | "";
  report: boolean;
  failed: boolean;
  conditions: BatchQuery;
  onOpen: (row: HardCopyRow) => void;
}) {
  const auth = useAuth(), canManage = canUseHardCopies(auth, "hard-copies:manage");
  const [hidden, setHidden] = useState<string[]>([]);
  const columns: BatchColumn<HardCopyRow>[] = [
    numberColumn(list.page, list.pageSize),
    ...COLUMNS,
    ...(report ? [personColumns.phone, personColumns.counsellor, ...HARD_COPY_DOCUMENTS.map(documentColumn)] : []),
    {
      key: "actions",
      header: "Actions",
      fixed: true,
      render: (r) => <ActionsMenu label={`Actions for ${r.fullName}`} items={[{ label: !canManage || r.cancelled ? "View Details" : "Received", onSelect: () => onOpen(r) }]} />,
    },
  ];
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
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key)).map((column) => ({ ...column, className: cn("px-2.5", column.className) }))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        {...(status === "NOT_RECEIVED" && !failed
          ? { emptyTitle: "Nothing is missing", emptyDescription: "No student with missing documents matches these filters." }
          : emptyText(failed, "students"))}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CheckCircle2, CircleX, Clock3, FileX2, Users } from "lucide-react";
import { DOCUMENT_STATUS_LABELS, type DocumentStatus } from "@crm/shared/document-steps";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { KpiCard } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { EMPTY_FILTERS } from "@/features/batches/types";
import { canUseDocuments } from "@/lib/nav-access";
import { extraQuery, FilterCard, NO_FILTERS, type ExtraFilters } from "./DocumentFilters";
import { rememberList } from "./list-return";
import { LoadError } from "./LoadError";
import { documentsBase } from "./nav";
import { ProgressBar } from "./ProgressBar";
import { CountMark, percent, share } from "./ReportParts";
import { documentsApi, type TypeReport, type TypeRow } from "./types";
import { useDocumentData, useDocumentReference } from "./useDocumentData";

const SEARCH_DELAY_MS = 350;
const COUNTS: Array<[DocumentStatus, "amber" | "rose" | null]> = [["NOT_UPLOADED", null], ["PENDING_V1", "amber"], ["PENDING_V2", "amber"], ["REJECTED_V1", "rose"], ["REJECTED_V2", "rose"]];

/** For each document type, how many active students stand in each state. A number opens its students. */
export function DocumentReport() {
  const auth = useAuth(), base = documentsBase(usePathname()), reference = useDocumentReference(), userId = auth.session?.user.id;
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [extra, setExtra] = useState<ExtraFilters>(NO_FILTERS);
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const conditions = useMemo(() => ({
    ...extraQuery(extra),
    ...(branchIds.length ? { branchIds: branchIds.join(",") } : {}),
    ...(search ? { search } : {}),
  }), [branchIds, extra, search]);
  const fetchReport = useCallback(() => documentsApi.typeReport(conditions), [conditions]);
  const { data, error, loading, reload } = useDocumentData<TypeReport>(fetchReport);

  const students = data?.students ?? 0, rows = data?.documents ?? [];
  /** The list opens with the same filters. The address holds only the document and the status, never the search. */
  const studentsWith = (row: TypeRow, status: DocumentStatus, content: React.ReactNode) =>
    // The list can filter by one document status only, so a report that is already filtered by one has no links.
    row.counts[status] && !extra.documentStatus ? (
      <Link
        href={`${base}/reports/students?type=${encodeURIComponent(row.typeId)}&documentStatus=${status}`}
        aria-label={`${row.name}, ${DOCUMENT_STATUS_LABELS[status]}: ${row.counts[status]}. Show the students`}
        onClick={() =>
          userId &&
          rememberList(`${base}/reports/students`, userId, {
            filters: { ...EMPTY_FILTERS, branchIds, search }, sort: null, page: 1, pageSize: 20, hidden: [], extra: { ...extra, typeIds: [row.typeId], documentStatus: status },
          })
        }
        className="block hover:underline"
      >
        {content}
      </Link>
    ) : content;
  const columns: BatchColumn<TypeRow>[] = [
    { key: "#", header: "#", fixed: true, className: "w-12", render: (_row, i) => i + 1 },
    { key: "name", header: "Document", exportKeys: ["name", "required"], render: (r) => <span className="block min-w-40 font-medium">{r.name}{!r.required && <span className="ml-2 text-xs font-normal text-ink-muted">Optional</span>}</span> },
    ...COUNTS.map(([status, tone]): BatchColumn<TypeRow> => ({
      key: status,
      header: DOCUMENT_STATUS_LABELS[status],
      className: "tabular-nums",
      render: (r) => studentsWith(r, status, tone ? <CountMark value={r.counts[status]} tone={tone} /> : r.counts[status]),
    })),
    { key: "VERIFIED", header: "Verified", className: "w-44", render: (r) => studentsWith(r, "VERIFIED", <ProgressBar tone="emerald" value={r.counts.VERIFIED} total={students} label={share(r.counts.VERIFIED, students)} />) },
  ];

  const required = rows.filter((row) => row.required), expected = students * required.length;
  const sum = (...statuses: DocumentStatus[]) => required.reduce((total, { counts }) => total + statuses.reduce((part, status) => part + counts[status], 0), 0);
  const value = (count: number) => (data ? count : "—"), part = (count: number) => (data ? `${percent(count, expected)}% of ${expected}` : undefined);
  const pending = sum("PENDING_V1", "PENDING_V2"), rejected = sum("REJECTED_V1", "REJECTED_V2"), verified = sum("VERIFIED"), missing = sum("NOT_UPLOADED");

  return (
    <>
      <PageHeader title="Document-wise Report" subtitle="How many active students have each document, and where it stands. Select a number to see those students." />
      <FilterCard
        reference={reference}
        branchIds={branchIds}
        search={typed}
        extra={extra}
        dates="Registered"
        statuses
        onChange={(change) => {
          if (change.branchIds) setBranchIds(change.branchIds);
          if (change.search !== undefined) setTyped(change.search);
          if (change.extra) setExtra((current) => ({ ...current, ...change.extra }));
        }}
        onClear={() => {
          setBranchIds([]);
          setTyped("");
          setExtra(NO_FILTERS);
        }}
      />
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {(!error || data) && (
        <>
          <section aria-label="Totals of the required documents" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard label="Students" value={value(students)} hint={data ? `${required.length} required documents each` : undefined} tone="indigo" icon={<Users className="h-4 w-4" />} />
            <KpiCard label="Not Uploaded" value={value(missing)} hint={part(missing)} tone="sky" icon={<FileX2 className="h-4 w-4" />} />
            <KpiCard label="Pending" value={value(pending)} hint="In Verification 1 or 2" tone="amber" icon={<Clock3 className="h-4 w-4" />} />
            <KpiCard label="Rejected" value={value(rejected)} hint="Needs a new file" tone="rose" icon={<CircleX className="h-4 w-4" />} />
            <KpiCard label="Verified" value={value(verified)} hint={part(verified)} tone="emerald" icon={<CheckCircle2 className="h-4 w-4" />} />
          </section>
          <BatchTableToolbar
            exportFile={{ name: "documents-document-wise", path: documentsApi.typeExportPath }}
            columns={columns}
            hidden={hidden}
            onHidden={setHidden}
            conditions={conditions}
            total={rows.length}
            canExport={canUseDocuments(auth, "documents:read", "documents:export")}
          />
          <DataTable columns={columns.filter(({ key }) => !hidden.includes(key))} rows={rows} rowKey={({ typeId }) => typeId} loading={loading} emptyTitle="No document types found" emptyDescription="Change the filters, or ask your Organization Admin to set up the document types." />
        </>
      )}
    </>
  );
}

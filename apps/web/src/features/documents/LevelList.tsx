"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { notFound, useParams, usePathname } from "next/navigation";
import { Files } from "lucide-react";
import { LEVEL_TABS, STUDENT_LEVEL_STATUS_LABELS, VERIFICATION_LEVELS, type LevelTab, type VerificationLevel } from "@crm/shared/document-steps";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { text } from "@/features/consultancy/columns";
import type { BatchQuery } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { canUseDocuments } from "@/lib/nav-access";
import { FilterCard } from "./DocumentFilters";
import { documentsBase } from "./nav";
import { dateTime, documentsApi, STUDENT_LEVEL_TONE, type LevelCounts, type LevelStudent } from "./types";
import { useDocumentReference } from "./useDocumentData";
import { emptyText, useDocumentList } from "./useDocumentList";

/** Where a student stands in a level. Someone who only waits for Verification 1 also shows what is already approved here. */
export const StudentLevelBadge = ({ student: { status, approved } }: { student: LevelStudent }) => (
  <div>
    <Badge tone={STUDENT_LEVEL_TONE[status]}>{STUDENT_LEVEL_STATUS_LABELS[status]}</Badge>
    {status === "AWAITING_V1" && <p className="mt-1 whitespace-nowrap text-xs text-ink-muted">{approved} approved in Verification 2</p>}
  </div>
);
export const reviewedText = ({ reviewed, total }: LevelStudent) => `${reviewed} of ${total} reviewed`;

/** The keys are those of the export. */
const columnsFor = (studentLink: (row: LevelStudent) => React.ReactNode): BatchColumn<LevelStudent>[] => [
  { key: "uploadedAt", header: "Uploaded", sortKey: "uploadedAt", className: "whitespace-nowrap", render: (r) => dateTime(r.uploadedAt) },
  { key: "registrationId", header: "Student ID", sortKey: "registrationId", className: "whitespace-nowrap", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
  { key: "fullName", header: "Student Name", sortKey: "fullName", render: studentLink },
  { key: "course", header: "Course", sortKey: "course", render: (r) => text(r.course) },
  { key: "batch", header: "Batch", render: (r) => text(r.batch) },
  { key: "branch", header: "Branch", sortKey: "branch", render: (r) => r.branch },
  { key: "counsellor", header: "Counsellor", sortKey: "counsellor", render: (r) => text(r.counsellor) },
  { key: "documents", header: "Documents", className: "whitespace-nowrap tabular-nums", render: reviewedText },
  { key: "status", header: "Status", render: (r) => <StudentLevelBadge student={r} /> },
];
const SUBTITLES: Record<VerificationLevel, { list: string; report: string }> = {
  1: {
    list: "Every student with uploaded documents. The longest waiting is on top.",
    report: "Every student with uploaded documents, and where they stand in Verification 1.",
  },
  2: {
    list: "Students with documents that were approved in Verification 1. The longest waiting is on top.",
    report: "Students with documents that passed Verification 1, and where they stand in Verification 2.",
  },
};

/** The students of one level, as a list of work or as its report. Their documents are on the View All page. */
export function LevelList({ level, report = false }: { level: VerificationLevel; report?: boolean }) {
  const auth = useAuth(), base = documentsBase(usePathname()), reference = useDocumentReference();
  const [counts, setCounts] = useState<LevelCounts | null>(null);
  const fetchPage = useCallback(async (query: BatchQuery) => {
    const reply = await (report ? documentsApi.levelReport(level, query) : documentsApi.level(level, query));
    setCounts((unwrapList(reply).meta?.counts as LevelCounts | undefined) ?? null);
    return reply;
  }, [level, report]);
  // The work starts with what is waiting. The report starts with everything.
  const list = useDocumentList<LevelStudent>(fetchPage, { status: report ? "" : "PENDING" });
  const { status } = list.filterProps.extra;
  const tabs: Array<LevelTab | ""> = [...LEVEL_TABS[level], ""];

  const columns: BatchColumn<LevelStudent>[] = [
    numberColumn(list.page, list.pageSize),
    ...columnsFor((r) => (
      <Link href={`${base}/students/${encodeURIComponent(r.studentId)}`} onClick={list.remember} className="font-medium text-brand hover:underline">{r.fullName}</Link>
    )),
    // The report opens without the permission of the level, but its documents do not.
    ...(canUseDocuments(auth, `documents:verify-${level}`)
      ? [{
          key: "actions",
          header: "Actions",
          fixed: true,
          render: (r: LevelStudent) => (
            <Link
              href={`${base}/verification/${level}/students/${encodeURIComponent(r.studentId)}`}
              onClick={list.remember}
              aria-label={`View all documents of ${r.fullName}`}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-100 bg-brand-soft px-3 text-xs font-medium text-brand hover:bg-indigo-100"
            >
              <Files className="h-3.5 w-3.5" /> View All
            </Link>
          ),
        }]
      : []),
  ];

  return (
    <>
      <PageHeader title={report ? `Verification ${level} Report` : `Document Verification ${level}`} subtitle={SUBTITLES[level][report ? "report" : "list"]} />
      <FilterCard reference={reference} {...list.filterProps} dates="Uploaded" />
      <div role="group" aria-label="Status" className="mb-3 flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item || "ALL"}
            type="button"
            aria-pressed={status === item}
            onClick={() => list.change({ extra: { status: item } })}
            className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition-colors", status === item ? "border-brand bg-brand text-white" : "border-borderline bg-white text-ink-secondary hover:text-ink")}
          >
            {item ? STUDENT_LEVEL_STATUS_LABELS[item] : "All"}{counts && <span className="ml-1.5 tabular-nums">{counts[item || "ALL"] ?? 0}</span>}
          </button>
        ))}
      </div>
      <BatchTableToolbar
        exportFile={{ name: `document-verification-${level}`, path: documentsApi.levelExportPath(level) }}
        columns={columns}
        hidden={list.hidden}
        onHidden={list.setHidden}
        conditions={list.conditions}
        total={list.total}
        canExport={report && canUseDocuments(auth, "documents:read", "documents:export")}
      />
      <DataTable
        columns={columns.filter(({ key }) => !list.hidden.includes(key)).map((column) => ({ ...column, className: cn("px-2.5", column.className) }))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        {...(status === "PENDING" && !list.failed ? { emptyTitle: "Nothing is waiting", emptyDescription: `No student is waiting for Verification ${level} with these filters.` } : emptyText(list.failed, "students"))}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

/** The level in the address. */
export const useLevel = (): VerificationLevel => {
  const params = useParams<{ level: string }>();
  const level = VERIFICATION_LEVELS.find((item) => String(item) === params.level);
  if (!level) notFound();
  return level;
};
export function LevelPage({ report }: { report?: boolean }) {
  const level = useLevel();
  return <LevelList key={level} level={level} report={report} />;
}

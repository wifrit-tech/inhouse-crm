"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { FileCheck2 } from "lucide-react";
import { DOCUMENT_STATUS_LABELS, DOCUMENT_STATUSES, LEVEL_STATUS_LABELS, levelStatusOf, OVERALL_STATUS_LABELS, VERIFICATION_LEVELS, type DocumentStatus } from "@crm/shared/document-steps";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { personColumns, text } from "@/features/consultancy/columns";
import { cn } from "@/lib/cn";
import { canUseDocuments } from "@/lib/nav-access";
import { FilterCard } from "./DocumentFilters";
import { documentsBase } from "./nav";
import { documentsApi, LEVEL_TONE, OVERALL_TONE, type DocumentStudent, type DocumentType } from "./types";
import { useDocumentReference } from "./useDocumentData";
import { emptyText, useDocumentList } from "./useDocumentList";

/** One document of a student: what each level decided. */
function BothLevels({ status }: { status: DocumentStatus }) {
  if (status === "NOT_UPLOADED") return <Badge>{DOCUMENT_STATUS_LABELS[status]}</Badge>;
  return (
    <span className="flex flex-col items-start gap-1">
      {VERIFICATION_LEVELS.map((level) => {
        const decided = levelStatusOf(level, status);
        return decided && <Badge key={level} tone={LEVEL_TONE[decided]}>V{level} {LEVEL_STATUS_LABELS[decided]}</Badge>;
      })}
    </span>
  );
}

const FIRST: BatchColumn<DocumentStudent>[] = [
  personColumns.registeredAt,
  personColumns.registrationId,
  personColumns.fullName,
  personColumns.phone,
  { key: "course", header: "Course", sortKey: "course", render: (r) => text(r.course) },
  { key: "batch", header: "Batch", render: (r) => text(r.batch) },
  personColumns.branch,
  personColumns.counsellor,
  { key: "overall", header: "Overall Status", sortKey: "overall", render: (r) => <Badge tone={OVERALL_TONE[r.overall]}>{OVERALL_STATUS_LABELS[r.overall]}</Badge> },
];
const typeColumn = ({ id, label }: DocumentType): BatchColumn<DocumentStudent> => ({ key: id, header: label, render: (r) => <BothLevels status={r.documents[id] ?? "NOT_UPLOADED"} /> });

/** Student-wise report: every active student with each document and the overall status. */
export function DocumentStudentList() {
  const auth = useAuth(), base = documentsBase(usePathname()), reference = useDocumentReference();
  // The document-wise report opens this list for one document and one status.
  const params = useSearchParams(), typeId = params.get("type"), documentStatus = params.get("documentStatus") ?? "";
  const list = useDocumentList<DocumentStudent>(documentsApi.students, {
    typeIds: typeId ? [typeId] : [],
    documentStatus: DOCUMENT_STATUSES.some((status) => status === documentStatus) ? documentStatus : "",
  });
  const { typeIds } = list.filterProps.extra;
  const types = typeIds.length ? reference.types.filter(({ id }) => typeIds.includes(id)) : reference.types;

  const columns: BatchColumn<DocumentStudent>[] = [
    numberColumn(list.page, list.pageSize),
    ...FIRST,
    ...types.map(typeColumn),
    {
      key: "actions",
      header: "Actions",
      fixed: true,
      render: (r) => (
        <Link
          href={`${base}/students/${encodeURIComponent(r.studentId)}`}
          onClick={list.remember}
          aria-label={`Open the documents of ${r.fullName}`}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-100 bg-brand-soft px-3 text-xs font-medium text-brand hover:bg-indigo-100"
        >
          <FileCheck2 className="h-3.5 w-3.5" /> Open
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Student-wise Report" subtitle="Every active student, with what each verification decided. Only the required documents count for the overall status." />
      <FilterCard reference={reference} {...list.filterProps} dates="Registered" statuses />
      <BatchTableToolbar
        exportFile={{ name: "documents-student-wise", path: documentsApi.studentExportPath }}
        columns={columns}
        hidden={list.hidden}
        onHidden={list.setHidden}
        conditions={list.conditions}
        total={list.total}
        canExport={canUseDocuments(auth, "documents:read", "documents:export")}
      />
      <DataTable
        columns={columns.filter(({ key }) => !list.hidden.includes(key)).map((column) => ({ ...column, className: cn("px-2.5", column.className) }))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        {...emptyText(list.failed, "students")}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

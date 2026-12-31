"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileCheck2 } from "lucide-react";
import { DOCUMENT_PROGRESS_STATUSES, DOCUMENT_STEPS, type DocumentProgressStatus, type DocumentStepId } from "@crm/shared/document-steps";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { useBatchList } from "@/features/batches/hooks";
import { personColumns, text } from "@/features/consultancy/columns";
import type { BatchQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { canUseDocuments } from "@/lib/nav-access";
import { forgetList, rememberedList, rememberList } from "./list-return";
import { documentsBase } from "./nav";
import { ProgressBar } from "./ProgressBar";
import { documentsApi, PROGRESS_STATUS, type DocumentStudent } from "./types";
import { useDocumentBranches } from "./useDocumentData";

const COLUMNS: BatchColumn<DocumentStudent>[] = [
  { ...personColumns.registeredAt, header: "Date" },
  personColumns.counsellor,
  { ...personColumns.source, header: "Source" },
  personColumns.branch,
  personColumns.registrationId,
  personColumns.fullName,
  personColumns.fatherName,
  personColumns.phone,
  personColumns.country,
  { key: "college", header: "College", sortKey: "college", render: (r) => <span className="line-clamp-2 min-w-32">{text(r.college)}</span> },
  {
    key: "uploaded",
    header: "File Upload Status",
    sortKey: "uploaded",
    render: ({ progress }) => <ProgressBar tone="brand" value={progress.uploaded} total={progress.required} label={`${progress.uploaded}/${progress.required} Files`} />,
  },
  {
    key: "verified",
    header: "Verified",
    sortKey: "verified",
    render: ({ progress, status }) => (
      <ProgressBar tone="emerald" value={progress.verified} total={progress.required} label={`${PROGRESS_STATUS[status].label} (${progress.verified}/${progress.required})`} />
    ),
  },
];
const STATUS_OPTIONS = DOCUMENT_PROGRESS_STATUSES.map((value) => ({ value, label: PROGRESS_STATUS[value].label }));

/** Verifying Step 1 and 2, and All Student List when there is no step. Give it a key, so that each list starts with its own filters. */
export function DocumentStudentList({ step }: { step?: DocumentStepId }) {
  const auth = useAuth(), pathname = usePathname(), base = documentsBase(pathname);
  const userId = auth.session?.user.id;
  // After Back from File Verify, the list opens as it was left.
  const [start] = useState(() => rememberedList(pathname, userId));
  useEffect(forgetList, []);
  const index = DOCUMENT_STEPS.findIndex(({ id }) => id === step);
  const branches = useDocumentBranches();
  const [status, setStatus] = useState<DocumentProgressStatus | "">(start?.status ?? "");
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState<string[]>(start?.hidden ?? []);

  const fetchPage = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await documentsApi.students({ ...query, step, status });
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [status, step]);
  const list = useBatchList<DocumentStudent>(fetchPage, true, start);
  const { filters, setFilters } = list;

  const columns: BatchColumn<DocumentStudent>[] = [
    numberColumn(list.page, list.pageSize),
    ...COLUMNS,
    {
      key: "actions",
      header: "Actions",
      fixed: true,
      render: (r) => (
        <Link
          href={`${base}/students/${encodeURIComponent(r.studentId)}${step ? `?from=${step}` : ""}`}
          onClick={() => userId && rememberList(pathname, userId, { filters, sort: list.sort, page: list.page, pageSize: list.pageSize, status, hidden })}
          aria-label={`File Verify: ${r.fullName}`}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-100 bg-brand-soft px-3 text-xs font-medium text-brand hover:bg-indigo-100"
        >
          <FileCheck2 className="h-3.5 w-3.5" /> File Verify
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={index < 0 ? "All Student List" : `Verifying ${DOCUMENT_STEPS[index]!.label}`}
        subtitle={
          index < 0
            ? "Every active student, with the documents of all steps."
            : index === 0
              ? "Check the documents that students have uploaded."
              : `Students whose documents of ${DOCUMENT_STEPS.slice(0, index).map(({ label }) => label).join(" and ")} are all verified.`
        }
      />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-3">
        <MultiSelect label="Branch" placeholder="All branches" options={branches} values={filters.branchIds} onChange={(branchIds) => setFilters({ ...filters, branchIds })} />
        <Select
          label="Status"
          placeholder="All statuses"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as DocumentProgressStatus | "");
            list.setPage(1);
          }}
        />
        <Input
          label="Search"
          type="search"
          maxLength={100}
          placeholder="Name, father name, student ID or mobile"
          value={filters.search}
          onChange={(event) => setFilters({ ...filters, search: event.target.value })}
        />
      </Card>
      <BatchTableToolbar
        exportFile={{ name: step ? `documents-${step}` : "documents-all-students", path: documentsApi.exportPath }}
        columns={columns}
        hidden={hidden}
        onHidden={setHidden}
        conditions={{ ...list.conditions, step, status }}
        total={list.total}
        canExport={canUseDocuments(auth, "documents:export")}
      />
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key)).map((column) => ({ ...column, className: cn("px-2.5", column.className) }))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle={failed ? "The list could not be loaded" : "No students found"}
        emptyDescription={failed ? "Check your connection. The list tries again on its own every few seconds." : "Change the filters and try again."}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

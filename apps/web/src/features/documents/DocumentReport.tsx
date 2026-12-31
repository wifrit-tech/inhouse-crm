"use client";

import React, { useCallback, useState } from "react";
import { CheckCircle2, CircleX, Clock3, FileUp, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, KpiCard } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { LoadError } from "./LoadError";
import { ProgressBar } from "./ProgressBar";
import { CountMark, percent, share } from "./ReportParts";
import { documentsApi, type DocumentReportData } from "./types";
import { useDocumentBranches, useDocumentData } from "./useDocumentData";

type Row = DocumentReportData["documents"][number];
/** Uploaded, but neither verified nor rejected yet. */
const pendingOf = ({ uploaded, verified, rejected }: Row) => uploaded - verified - rejected;

const columnsFor = (students: number): Column<Row>[] => [
  { key: "#", header: "#", className: "w-12", render: (_row, i) => i + 1 },
  { key: "name", header: "Document", render: (r) => <span className="block min-w-40 font-medium">{r.name}</span> },
  { key: "uploaded", header: "Uploaded", className: "w-44", render: (r) => <ProgressBar tone="brand" value={r.uploaded} total={students} label={share(r.uploaded, students)} /> },
  { key: "verified", header: "Verified", className: "w-44", render: (r) => <ProgressBar tone="emerald" value={r.verified} total={students} label={share(r.verified, students)} /> },
  { key: "pending", header: "Check Pending", className: "w-36 tabular-nums", render: (r) => <CountMark value={pendingOf(r)} tone="amber" /> },
  { key: "rejected", header: "Rejected", className: "w-28 tabular-nums", render: (r) => <CountMark value={r.rejected} tone="rose" /> },
  { key: "missing", header: "Not Uploaded", className: "w-32 tabular-nums", render: (r) => r.missing },
];

/** For each document type, how many active students have uploaded it and what was decided. */
export function DocumentReport() {
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const branches = useDocumentBranches();
  const fetchReport = useCallback(() => documentsApi.documentReport({ branchIds: branchIds.join(",") }), [branchIds]);
  const { data, error, loading, reload } = useDocumentData<DocumentReportData>(fetchReport);

  const documents = data?.documents ?? [];
  // The report comes in the order of the steps, then the documents that belong to none.
  const groups = [...new Set(documents.map(({ step }) => step))].map((step) => ({ step, rows: documents.filter((row) => row.step === step) }));
  const inSteps = documents.filter(({ step }) => step);
  const sum = (count: (row: Row) => number) => inSteps.reduce((total, row) => total + count(row), 0);
  const uploaded = sum((r) => r.uploaded), verified = sum((r) => r.verified);
  const expected = (data?.students ?? 0) * inSteps.length;
  const value = (count: number) => (data ? count : "—");

  return (
    <>
      <PageHeader title="Reports (Documents Wise)" subtitle="Which documents students have uploaded, and what still has to be checked. The newest file of each document counts." />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-3">
        <MultiSelect label="Branch" placeholder="All branches" options={branches} values={branchIds} onChange={setBranchIds} />
      </Card>
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {(!error || data) && (
        <>
          <section aria-label="Totals of the documents in the steps" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <KpiCard label="Active Students" value={value(data?.students ?? 0)} hint={data ? `${inSteps.length} documents each` : undefined} tone="indigo" icon={<Users className="h-4 w-4" />} />
            <KpiCard label="Uploaded" value={value(uploaded)} hint={data ? `${percent(uploaded, expected)}% of ${expected} files` : undefined} tone="sky" icon={<FileUp className="h-4 w-4" />} />
            <KpiCard label="Verified" value={value(verified)} hint={data ? `${percent(verified, uploaded)}% of uploaded` : undefined} tone="emerald" icon={<CheckCircle2 className="h-4 w-4" />} />
            <KpiCard label="Check Pending" value={value(sum(pendingOf))} hint="Uploaded, not checked yet" tone="amber" icon={<Clock3 className="h-4 w-4" />} />
            <KpiCard label="Rejected" value={value(sum((r) => r.rejected))} hint="Needs a new file" tone="rose" icon={<CircleX className="h-4 w-4" />} />
          </section>
          {groups.length ? groups.map(({ step, rows }) => (
            <section key={step ?? "others"} className="mb-6" aria-label={step ?? "Other Documents"}>
              <h2 className="mb-2 text-sm font-semibold text-ink">
                {step ?? "Other Documents"}
                {!step && <span className="ml-2 text-xs font-normal text-ink-muted">Not part of any step, so not in the totals above</span>}
              </h2>
              <DataTable columns={columnsFor(data?.students ?? 0)} rows={rows} rowKey={({ typeId }) => typeId} loading={loading} />
            </section>
          )) : (
            <DataTable columns={columnsFor(0)} rows={[]} rowKey={({ typeId }) => typeId} loading={loading} emptyTitle="No document types found" emptyDescription="Ask your Organization Admin to set up the document types." />
          )}
        </>
      )}
    </>
  );
}

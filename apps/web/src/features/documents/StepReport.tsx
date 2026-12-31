"use client";

import React, { useCallback, useState } from "react";
import { DOCUMENT_STEPS, type DocumentStepId } from "@crm/shared/document-steps";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { cn } from "@/lib/cn";
import { LoadError } from "./LoadError";
import { ProgressBar } from "./ProgressBar";
import { SegmentBar, share } from "./ReportParts";
import { documentsApi, type StepCounts, type StepReportRow } from "./types";
import { useDocumentBranches, useDocumentData } from "./useDocumentData";

const EMPTY: StepCounts = { students: 0, completed: 0, partial: 0, notUploaded: 0 };
const TOTAL = "total";
interface Row { key: string; name: string; counts: StepCounts }

const totalOf = (rows: Row[]): StepCounts =>
  rows.reduce((total, { counts }) => ({
    students: total.students + counts.students,
    completed: total.completed + counts.completed,
    partial: total.partial + counts.partial,
    notUploaded: total.notUploaded + counts.notUploaded,
  }), EMPTY);
const segmentsOf = ({ completed, partial, notUploaded }: StepCounts) => [
  { label: "Completed", value: completed, className: "bg-emerald-500" },
  { label: "Partial", value: partial, className: "bg-amber-400" },
  { label: "Not Uploaded", value: notUploaded, className: "bg-slate-300" },
];

const columnsFor = (nameHeader: string): Column<Row>[] => {
  const cell = (row: Row, value: React.ReactNode) => <span className={cn(row.key === TOTAL && "font-semibold")}>{value}</span>;
  const count = (key: keyof StepCounts, header: string): Column<Row> => ({ key, header, className: "w-32 tabular-nums", render: (r) => cell(r, r.counts[key]) });
  return [
    { key: "name", header: nameHeader, render: (r) => cell(r, r.name) },
    count("students", "Students"),
    count("completed", "Completed"),
    count("partial", "Partial"),
    count("notUploaded", "Not Uploaded"),
    {
      key: "progress",
      header: "Completed %",
      className: "w-48",
      render: ({ counts }) => (counts.students ? <ProgressBar tone="emerald" value={counts.completed} total={counts.students} label={share(counts.completed, counts.students)} /> : "—"),
    },
  ];
};

/** How many students stand where in each step, for every branch or counsellor. */
export function StepReport() {
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [groupBy, setGroupBy] = useState("branch");
  const branches = useDocumentBranches();
  const fetchReport = useCallback(() => documentsApi.stepReport({ branchIds: branchIds.join(","), groupBy }), [branchIds, groupBy]);
  const { data, error, loading, reload } = useDocumentData<StepReportRow[]>(fetchReport);

  const columns = columnsFor(groupBy === "branch" ? "Branch" : "Counsellor");
  const rowsOf = (step: DocumentStepId) => (data ?? []).map(({ id, name, steps }): Row => ({ key: id ?? "none", name: name ?? "No counsellor", counts: steps[step] ?? EMPTY }));
  const steps = DOCUMENT_STEPS.map(({ id, label }) => {
    const rows = rowsOf(id);
    return { id, label, rows, total: totalOf(rows) };
  });

  return (
    <>
      <PageHeader title="Reports (Step Wise)" subtitle="Where active students stand in each step. A student counts in a step after the earlier steps are verified." />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-3">
        <MultiSelect label="Branch" placeholder="All branches" options={branches} values={branchIds} onChange={setBranchIds} />
        <Select label="Show by" options={[{ value: "branch", label: "Branch" }, { value: "counsellor", label: "Counsellor" }]} value={groupBy} onChange={(event) => setGroupBy(event.target.value)} />
      </Card>
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data?.length ? (
        !error && <DataTable columns={columns} rows={[]} rowKey={({ key }) => key} loading={loading} emptyTitle="No students found" emptyDescription="Change the filters and try again." />
      ) : (
        <>
          <div className="mb-5 grid gap-3 lg:grid-cols-2">
            {steps.map(({ id, label, total }) => (
              <Card key={id} className="p-4 sm:p-5">
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h2 className="text-sm font-semibold text-ink">{label}</h2>
                  <p className="text-xs text-ink-secondary"><span className="text-xl font-bold tabular-nums text-ink">{total.students}</span> {total.students === 1 ? "student" : "students"}</p>
                </div>
                {total.students ? <SegmentBar label={label} segments={segmentsOf(total)} total={total.students} /> : <p className="py-3 text-sm text-ink-muted">No student has reached this step yet.</p>}
              </Card>
            ))}
          </div>
          {steps.map(({ id, label, rows, total }) => (
            <section key={id} className="mb-6" aria-label={label}>
              <h2 className="mb-2 text-sm font-semibold text-ink">{label}</h2>
              <DataTable columns={columns} rows={[...rows, { key: TOTAL, name: "Total", counts: total }]} rowKey={({ key }) => key} loading={loading} />
            </section>
          ))}
        </>
      )}
    </>
  );
}

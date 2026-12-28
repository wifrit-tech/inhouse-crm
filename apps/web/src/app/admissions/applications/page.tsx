"use client";

import React, { Suspense, useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/ToastProvider";
import { admissionsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { formatDate } from "@/lib/cn";
import { ApplicationDrawer } from "@/features/admissions/ApplicationDrawer";
import type { AdmissionApplication } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

function ApplicationsContent() {
  const toast = useToast();
  const params = useSearchParams();
  const [rows, setRows] = useState<AdmissionApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const res = await admissionsApi.applications({
        collegeId: params.get("collegeId") || undefined,
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        page: 1,
        pageSize: 30,
      });
      if (run.isCurrent()) setRows(unwrapList<AdmissionApplication>(res).items);
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load applications", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [params, search, statusFilter, toast]);

  const reload = useLiveData(load);

  const columns: Column<AdmissionApplication>[] = [
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <span className="font-medium text-ink">
          {r.student?.fullName ||
            r.student?.name ||
            [r.student?.firstName, r.student?.lastName].filter(Boolean).join(" ") ||
            r.id}
        </span>
      ),
    },
    { key: "college", header: "College", render: (r) => r.college?.name || "—" },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    { key: "exam", header: "Exam", render: (r) => <StatusBadge status={r.examStatus || "PENDING"} /> },
    { key: "assignee", header: "Officer", render: (r) => r.assignedTo?.name || r.assignee?.name || <span className="text-ink-muted">Unassigned</span> },
    { key: "created", header: "Updated", render: (r) => formatDate(r.updatedAt || r.createdAt) },
  ];

  return (
    <AppShell>
      <PageHeader
        title="Admission Applications"
        subtitle="Click any application row to open the full detail workspace drawer."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-card border border-borderline bg-white p-3 shadow-card">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            placeholder="Search student or college…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-borderline bg-white px-3 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="CREATED">Created</option>
          <option value="DOCUMENTS_PENDING">Documents Pending</option>
          <option value="READY_FOR_SUBMISSION">Ready for Submission</option>
          <option value="APPLIED">Applied</option>
          <option value="UNDER_COLLEGE_REVIEW">Under College Review</option>
          <option value="ADMISSION_LETTER_RECEIVED">Letter Received</option>
          <option value="REJECTED">Rejected</option>
          <option value="ON_HOLD">On Hold</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        onRowClick={(row) => setSelectedId(row.id)}
      />

      <ApplicationDrawer
        applicationId={selectedId}
        onClose={() => setSelectedId(null)}
        onChanged={reload}
      />
    </AppShell>
  );
}

export default function AdmissionsApplicationsPage() {
  return (
    <Suspense>
      <ApplicationsContent />
    </Suspense>
  );
}

"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { OptionBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Drawer } from "@/components/ui/Drawer";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { ExamInterviewForm } from "@/features/admissions/ExamInterviewForm";
import { OfficerNames } from "@/features/admissions/OfficerNames";
import { optionOf } from "@/features/dropdowns/options";
import { useLayout } from "@/features/layouts/useLayout";
import { admissionsApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate } from "@/lib/cn";
import type { AdmissionApplication, FormOption } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const SEARCH_DELAY_MS = 300;

export default function ExamInterviewPage() {
  const toast = useToast();
  const [rows, setRows] = useState<AdmissionApplication[]>([]);
  const [names, setNames] = useState<{ statuses?: FormOption[]; examStatuses?: FormOption[] }>({});
  const [listLayout, setListLayout] = useState<unknown>();
  const { arrange, query: layoutQuery, bar: previewBar } = useLayout("exam-interview", listLayout);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [editing, setEditing] = useState<AdmissionApplication | null>(null);
  const [application, setApplication] = useState<AdmissionApplication | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const list = unwrapList<AdmissionApplication>(await admissionsApi.applications({ view: "exam-interview", status: "APPLIED", search: search || undefined, page, pageSize, ...layoutQuery }));
      if (!run.isCurrent()) return;
      const count = Number(list.meta?.total ?? list.items.length);
      setRows(list.items);
      setNames(list.meta ?? {});
      setListLayout(list.meta?.layout);
      setTotal(count);
      // The last row of the last page may have left the list.
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(count / pageSize))));
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load the applications", err instanceof Error ? err.message : "Please try again.");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [layoutQuery, page, pageSize, search, toast]);
  const reload = useLiveData(load);

  const close = useCallback(() => {
    setEditing(null);
    setApplication(null);
  }, []);

  // Loaded once for each Edit. A refresh would overwrite what is being typed.
  const editingId = editing?.id;
  useEffect(() => {
    if (!editingId) return;
    let current = true;
    admissionsApi.application(editingId)
      .then((res) => { if (current) setApplication(unwrapData<AdmissionApplication>(res)); })
      .catch((err) => {
        if (!current) return;
        toast.error("Could not open the exam / interview", err instanceof Error ? err.message : "Please try again.");
        close();
      });
    return () => { current = false; };
  }, [close, editingId, toast]);

  const columns: Column<AdmissionApplication>[] = [
    { key: "student", header: "Student", render: (r) => <span className="font-medium text-ink">{r.student?.fullName || r.id}</span> },
    { key: "registrationId", header: "Registration ID", render: (r) => r.student?.registrationId || "—" },
    { key: "phone", header: "Phone", render: (r) => r.student?.phone || "—" },
    { key: "college", header: "College", render: (r) => r.college?.name || "—" },
    { key: "status", header: "Status", render: (r) => <OptionBadge status={r.status || optionOf(names.statuses, "APPLIED")} /> },
    { key: "exam", header: "Exam / Interview", render: (r) => <OptionBadge status={r.examStatus || optionOf(names.examStatuses, "PENDING")} /> },
    { key: "assignee", header: "Officer", render: (r) => <OfficerNames application={r} /> },
    { key: "updated", header: "Updated", render: (r) => formatDate(r.updatedAt) },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <Button size="sm" variant="secondary" aria-label={`Edit exam / interview: ${r.student?.fullName || "student"}, ${r.college?.name || "college"}`} onClick={() => setEditing(r)}>
          Edit
        </Button>
      ),
    },
  ];

  return (
    <AppShell>
      {previewBar}
      <PageHeader title="Exam / Interview" subtitle="Applications with the status Applied. Choose Edit to enter the exam or interview." />

      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-card border border-borderline bg-white p-3 shadow-card">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            aria-label="Search student or college"
            placeholder="Search student or college…"
            maxLength={200}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <DataTable
        columns={arrange(columns)}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No applied students found"
        emptyDescription="Students appear here when their application status is Applied."
      />
      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={setPage}
        onPageSize={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />

      <Drawer
        open={Boolean(editing)}
        onClose={close}
        title={editing?.student?.fullName || "Exam / Interview"}
        subtitle={[editing?.student?.registrationId, editing?.college?.name].filter(Boolean).join(" · ")}
        headerExtra={editing && <OptionBadge status={editing.status || optionOf(names.statuses, "APPLIED")} />}
      >
        {application && application.id === editingId ? (
          <ExamInterviewForm
            key={application.id}
            application={application}
            onSaved={() => {
              close();
              void reload();
            }}
          />
        ) : (
          <p className="text-sm text-ink-muted">Loading exam / interview…</p>
        )}
      </Drawer>
    </AppShell>
  );
}

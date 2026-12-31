"use client";

import React, { useCallback, useState } from "react";
import { CalendarClock, CheckCircle2, Clock, Eye, Pencil, Plus, XCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { KpiCard } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/ToastProvider";
import { useServerList } from "@/features/batches/hooks";
import { errorText } from "@/features/batches/types";
import { momentText } from "@/features/translations/types";
import { examBatchesApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { EditExamStudent } from "./EditExamStudent";
import { ExamBatchForm } from "./ExamBatchForm";
import { ExamBatchView } from "./ExamBatchView";
import { filterQuery, STATUS_LABELS, STATUS_TONES, TYPE_LABELS, TYPE_TONES, type ExamBatchDetail, type ExamBatchRow, type ExamStatus, type ExamStudentRow, type ExamSummary } from "./types";

const CARDS = [
  { key: "pending", status: "PENDING", tone: "amber", icon: <Clock className="h-4 w-4" /> },
  { key: "scheduled", status: "SCHEDULED", tone: "indigo", icon: <CalendarClock className="h-4 w-4" /> },
  { key: "passed", status: "PASSED", tone: "emerald", icon: <CheckCircle2 className="h-4 w-4" /> },
  { key: "failed", status: "FAILED", tone: "rose", icon: <XCircle className="h-4 w-4" /> },
] as const;
const BATCH_FILTERS = { search: "", type: "" };
const STUDENT_FILTERS: { search: string; status: ExamStatus | "" } = { search: "", status: "" };

export function ExamBatches() {
  const toast = useToast();
  const [tab, setTab] = useState("students");
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [editingBatch, setEditingBatch] = useState<ExamBatchDetail | null>(null);
  const [editingStudent, setEditingStudent] = useState<ExamStudentRow | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [summary, setSummary] = useState<ExamSummary | null>(null);
  const batches = useServerList<ExamBatchRow, typeof BATCH_FILTERS>(examBatchesApi.list, BATCH_FILTERS, filterQuery);
  const students = useServerList<ExamStudentRow, typeof STUDENT_FILTERS>(examBatchesApi.students, STUDENT_FILTERS, filterQuery);

  const loadSummary = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<ExamSummary>(await examBatchesApi.summary());
      if (run.isCurrent()) setSummary(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the totals", errorText(error));
    }
  }, [toast]);
  const reloadSummary = useLiveData(loadSummary);
  const refresh = () => {
    void batches.reload();
    void students.reload();
    void reloadSummary();
  };

  /** The list has no instructions, so the form needs the whole batch. */
  const editBatch = async (id: string) => {
    setOpening(id);
    try {
      setEditingBatch(unwrapData<ExamBatchDetail>(await examBatchesApi.detail(id)));
      setEditingStudent(null);
    } catch (error) {
      toast.error("Could not open the exam batch", errorText(error));
    } finally {
      setOpening(null);
    }
  };
  const edit = (name: string, onClick: () => void, loading = false) => (
    <Button size="sm" variant="secondary" loading={loading} aria-label={`Edit ${name}`} icon={<Pencil className="h-3.5 w-3.5" />} onClick={onClick}>Edit</Button>
  );
  const view = (id: string) => <Button size="sm" variant="soft" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setViewing(id)}>View</Button>;
  const batchColumns: Column<ExamBatchRow>[] = [
    { key: "name", header: "Batch Name", render: (r) => <span className="font-medium text-ink">{r.name}</span> },
    { key: "type", header: "Exam Type", render: (r) => <Badge tone={TYPE_TONES[r.type]}>{TYPE_LABELS[r.type]}</Badge> },
    { key: "examAt", header: "Date & Time", className: "whitespace-nowrap", render: (r) => momentText(r.examAt) },
    { key: "students", header: "Students", render: (r) => r.students },
    { key: "informed", header: "Link Sent", render: (r) => (r.meetingUrl ? `${r.informed} of ${r.students}` : <span className="text-amber-700">No link yet</span>) },
    { key: "results", header: "Results", className: "whitespace-nowrap", render: (r) => `${r.passed} passed, ${r.failed} failed` },
    { key: "actions", header: "Actions", render: (r) => <div className="flex items-center gap-1.5">{view(r.id)}{edit(r.name, () => void editBatch(r.id), opening === r.id)}</div> },
  ];
  const studentColumns: Column<ExamStudentRow>[] = [
    { key: "registrationId", header: "Student ID", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
    { key: "fullName", header: "Student Name", render: (r) => <span className="font-medium text-ink">{r.fullName}</span> },
    { key: "phone", header: "Mobile", render: (r) => r.phone },
    { key: "college", header: "College", render: (r) => r.college },
    { key: "status", header: "Exam Status", render: (r) => <Badge tone={STATUS_TONES[r.status]}>{STATUS_LABELS[r.status]}</Badge> },
    {
      key: "exam",
      header: "Exam Batch",
      render: (r) => (r.examName && r.examType ? <div><p>{r.examName} ({TYPE_LABELS[r.examType]})</p><p className="text-xs text-ink-muted">{momentText(r.examAt)}</p></div> : "—"),
    },
    { key: "actions", header: "Actions", render: (r) => <div className="flex items-center gap-1.5">{edit(r.fullName, () => setEditingStudent(r))}{r.examBatchId && view(r.examBatchId)}</div> },
  ];

  return (
    <>
      <PageHeader
        title="Exam Batch"
        subtitle="Group students for a written exam or an interview, and send them the meeting link."
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>Create Exam Batch</Button>}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {CARDS.map(({ key, status, tone, icon }) => {
          const active = tab === "students" && students.filters.status === status;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setTab("students");
                students.setFilters({ ...students.filters, status });
              }}
              className={cn("rounded-card text-left transition focus:outline-none focus:ring-2 focus:ring-brand/25", active && "ring-2 ring-brand/40")}
            >
              <KpiCard label={STATUS_LABELS[status]} value={summary?.[key] ?? "—"} tone={tone} icon={icon} />
            </button>
          );
        })}
      </div>

      <Tabs variant="underline" className="mb-4" active={tab} onChange={setTab} items={[{ id: "students", label: "Students" }, { id: "batches", label: "Exam Batches" }]} />

      {tab === "batches" ? (
        <>
          <div className="mb-4 grid gap-3 sm:max-w-xl sm:grid-cols-2">
            <Input label="Search" placeholder="Batch name…" value={batches.filters.search} onChange={(event) => batches.setFilters({ ...batches.filters, search: event.target.value })} />
            <Select
              label="Exam Type"
              value={batches.filters.type}
              options={[{ value: "", label: "All" }, ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))]}
              onChange={(event) => batches.setFilters({ ...batches.filters, type: event.target.value })}
            />
          </div>
          <DataTable columns={batchColumns} rows={batches.rows} rowKey={({ id }) => id} loading={batches.loading} emptyTitle="No exam batches yet" emptyDescription="Use Create Exam Batch to make the first one." />
          <Pagination page={batches.page} pageSize={batches.pageSize} total={batches.total} onPage={batches.setPage} onPageSize={batches.setPageSize} />
        </>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:max-w-xl sm:grid-cols-2">
            <Input label="Search" placeholder="Name, mobile or college…" value={students.filters.search} onChange={(event) => students.setFilters({ ...students.filters, search: event.target.value })} />
            <Select
              label="Exam Status"
              value={students.filters.status}
              options={[{ value: "", label: "All" }, ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))]}
              onChange={(event) => students.setFilters({ ...students.filters, status: event.target.value as ExamStatus | "" })}
            />
          </div>
          <DataTable columns={studentColumns} rows={students.rows} rowKey={({ applicationId }) => applicationId} loading={students.loading} emptyTitle="No students found" emptyDescription="Students appear here when their translation is marked Received." />
          <Pagination page={students.page} pageSize={students.pageSize} total={students.total} onPage={students.setPage} onPageSize={students.setPageSize} />
        </>
      )}

      {creating && (
        <ExamBatchForm
          batch={null}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            setViewing(id);
            refresh();
          }}
        />
      )}
      {editingStudent && <EditExamStudent row={editingStudent} onClose={() => setEditingStudent(null)} onChanged={refresh} onEditBatch={(id) => void editBatch(id)} />}
      {editingBatch && (
        <ExamBatchForm
          batch={editingBatch}
          onClose={() => setEditingBatch(null)}
          onSaved={() => {
            setEditingBatch(null);
            refresh();
          }}
        />
      )}
      {viewing && <ExamBatchView key={viewing} batchId={viewing} onClose={() => setViewing(null)} onChanged={refresh} />}
    </>
  );
}

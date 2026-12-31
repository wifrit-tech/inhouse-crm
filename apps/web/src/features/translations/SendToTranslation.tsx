"use client";

import React, { useCallback, useState } from "react";
import { CheckCircle2, Clock, Eye, FileText, Plus, RefreshCw, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { KpiCard } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { TableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { useSelection, useServerList } from "@/features/batches/hooks";
import { errorText, shortLeadId } from "@/features/batches/types";
import { CollegeTypeBadge } from "@/features/colleges/CollegeTypeBadge";
import { translationsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { AddTranslatorModal } from "./AddTranslatorModal";
import { TranslationDrawer } from "./TranslationDrawer";
import { TranslationFilters } from "./TranslationFilters";
import {
  EMPTY_REFERENCE, filterQuery, momentText, STATUS_LABELS, STATUS_TONES,
  type TranslationFilterValues, type TranslationReference, type TranslationRow, type TranslationStatus, type TranslationSummary,
} from "./types";

const MAX_STUDENTS = 100;
const text = (value: string | null) => value || "—";

const CARDS: Array<{ key: "eligible" | "applied" | "pending" | "received"; label: string; statuses: TranslationStatus[]; tone: "indigo" | "emerald" | "amber" | "sky"; icon: React.ReactNode }> = [
  { key: "eligible", label: "Total Eligible", statuses: [], tone: "indigo", icon: <Users className="h-4 w-4" /> },
  { key: "applied", label: "Applied", statuses: ["APPLIED"], tone: "emerald", icon: <CheckCircle2 className="h-4 w-4" /> },
  { key: "pending", label: "Pending Apply", statuses: ["PENDING"], tone: "amber", icon: <Clock className="h-4 w-4" /> },
  { key: "received", label: "Received", statuses: ["RECEIVED"], tone: "sky", icon: <FileText className="h-4 w-4" /> },
];

export function SendToTranslation({ initialFilters }: { initialFilters: TranslationFilterValues }) {
  const toast = useToast();
  const list = useServerList<TranslationRow, TranslationFilterValues>(translationsApi.list, initialFilters, filterQuery);
  const selection = useSelection(list.rows, ({ applicationId }) => applicationId, ({ status }) => status !== "RECEIVED");
  const [summary, setSummary] = useState<TranslationSummary | null>(null);
  const [reference, setReference] = useState<TranslationReference>(EMPTY_REFERENCE);
  const [hidden, setHidden] = useState<string[]>([]);
  const [translatorId, setTranslatorId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<TranslationRow | null>(null);

  const loadSide = useCallback(async (run: LiveRun) => {
    try {
      const [totals, options] = await Promise.all([translationsApi.summary(), translationsApi.referenceData()]);
      if (!run.isCurrent()) return;
      setSummary(unwrapData<TranslationSummary>(totals));
      setReference(unwrapData<TranslationReference>(options));
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the totals and filters", errorText(error));
    }
  }, [toast]);
  const reloadSide = useLiveData(loadSide);
  const refresh = () => {
    selection.clear();
    void list.reload();
    void reloadSide();
  };

  const count = selection.ids.length;
  const tooMany = count > MAX_STUDENTS;
  const all = (status: TranslationStatus) => count > 0 && selection.items.every((item) => item.status === status);
  const mixed = count > 0 && !all("PENDING") && !all("APPLIED");
  const students = `${count} ${count === 1 ? "student" : "students"}`;

  const save = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      setRemarks("");
    } catch (error) {
      toast.error("Nothing was saved", errorText(error));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const columns: BatchColumn<TranslationRow>[] = [
    numberColumn(list.page, list.pageSize),
    { key: "leadId", header: "Lead ID", sortKey: "leadId", render: (r) => (r.leadId ? <span title={r.leadId} className="font-mono text-xs">{shortLeadId(r.leadId)}</span> : "—") },
    { key: "counsellor", header: "Counsellor", sortKey: "counsellor", render: (r) => text(r.counsellor) },
    { key: "source", header: "Source", sortKey: "source", render: (r) => text(r.source) },
    { key: "branch", header: "Branch", sortKey: "branch", render: (r) => r.branch },
    { key: "age", header: "Age", sortKey: "age", className: "whitespace-nowrap", render: (r) => text(r.age) },
    { key: "registrationId", header: "Student ID", sortKey: "registrationId", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
    {
      key: "fullName",
      header: "Student Name",
      sortKey: "fullName",
      render: (r) => <button type="button" onClick={() => setViewing(r)} className="text-left font-medium text-brand hover:underline">{r.fullName}</button>,
    },
    { key: "fatherName", header: "Father Name", sortKey: "fatherName", render: (r) => text(r.fatherName) },
    { key: "phone", header: "Mobile", render: (r) => r.phone },
    { key: "country", header: "Country", sortKey: "country", render: (r) => r.country },
    {
      key: "college",
      header: "College (Self/Other)",
      sortKey: "college",
      exportKeys: ["college", "collegeType"],
      render: (r) => <div className="min-w-[150px] space-y-1"><p>{r.college}</p><CollegeTypeBadge type={r.collegeType} /></div>,
    },
    { key: "translator", header: "Send to Translator", sortKey: "translator", render: (r) => text(r.translator) },
    {
      key: "status",
      header: "Apply Status",
      sortKey: "status",
      render: (r) => (
        <div className="space-y-1 whitespace-nowrap">
          <Badge tone={STATUS_TONES[r.status]}>{STATUS_LABELS[r.status]}</Badge>
          {r.status !== "PENDING" && <p className="text-xs text-ink-muted">{momentText(r.status === "RECEIVED" ? r.receivedAt : r.appliedAt)}</p>}
        </div>
      ),
    },
    { key: "actions", header: "Actions", fixed: true, render: (r) => <Button size="sm" variant="soft" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setViewing(r)}>View</Button> },
  ];

  return (
    <>
      <PageHeader
        title="Send to Translation"
        subtitle="Send students' documents to a translator for their 1st college, and mark them when they come back."
        actions={<Button variant="secondary" loading={list.loading} icon={<RefreshCw className="h-4 w-4" />} onClick={refresh}>Refresh</Button>}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {CARDS.map(({ key, label, statuses, tone, icon }) => {
          const active = list.filters.statuses.join() === statuses.join();
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => list.setFilters({ ...list.filters, statuses })}
              className={cn("rounded-card text-left transition focus:outline-none focus:ring-2 focus:ring-brand/25", active && "ring-2 ring-brand/40")}
            >
              <KpiCard label={label} value={summary?.[key] ?? "—"} tone={tone} icon={icon} />
            </button>
          );
        })}
      </div>

      <TranslationFilters values={list.filters} onChange={list.setFilters} reference={reference} />

      <div className="mb-4 space-y-3 rounded-card border border-borderline bg-white p-4 shadow-card">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
          <div className="flex items-end gap-2">
            <MultiSelect
              single
              required
              label="Translator"
              className="min-w-0 flex-1"
              placeholder="Select translator…"
              options={reference.translators.filter(({ isActive }) => isActive).map(({ id, name }) => ({ value: id, label: name }))}
              values={translatorId ? [translatorId] : []}
              onChange={([id]) => setTranslatorId(id ?? "")}
            />
            <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add</Button>
          </div>
          <Input label="Remarks (Optional)" maxLength={500} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button
              loading={busy}
              disabled={!all("PENDING") || !translatorId || tooMany}
              onClick={() => void save(() => translationsApi.apply({ applicationIds: selection.ids, translatorId, remarks: remarks.trim() || null }), `${students} sent to the translator`)}
            >
              Apply
            </Button>
            <Button variant="soft" disabled={busy || !all("APPLIED") || tooMany} onClick={() => void save(() => translationsApi.receive(selection.ids), `Translation received for ${students}`)}>Mark Received</Button>
          </div>
        </div>
        <p className="text-sm text-ink-secondary">
          <span className="font-medium text-ink">{count}</span> selected
          {!count && <span className="ml-2 text-xs text-ink-muted">Tick pending students to send them, or applied students to mark them received.</span>}
          {mixed && <span className="ml-2 text-rose-600">Select only pending or only applied students.</span>}
          {tooMany && <span className="ml-2 text-rose-600">Select up to {MAX_STUDENTS} at a time.</span>}
          {count > 0 && <button type="button" onClick={selection.clear} className="ml-3 text-xs font-medium text-brand hover:underline">Clear selection</button>}
        </p>
      </div>

      <TableToolbar fileName="document-translation" exportPath={translationsApi.exportPath} columns={columns} hidden={hidden} onHidden={setHidden} conditions={list.conditions} total={list.total} canExport />
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key))}
        rows={list.rows}
        rowKey={({ applicationId }) => applicationId}
        loading={list.loading}
        selectable
        isRowSelectable={({ status }) => status !== "RECEIVED"}
        selectedIds={selection.ids}
        onToggleRow={selection.toggle}
        onToggleAll={selection.toggleAll}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle="No students found"
        emptyDescription="Paid students with a college application appear here."
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />

      {adding && (
        <AddTranslatorModal
          existing={reference.translators.map(({ name }) => name)}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            setTranslatorId(id);
            void reloadSide();
          }}
        />
      )}
      {viewing && <TranslationDrawer row={viewing} onClose={() => setViewing(null)} onChanged={refresh} />}
    </>
  );
}

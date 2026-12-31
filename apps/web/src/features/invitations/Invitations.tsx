"use client";

import React, { useCallback, useState } from "react";
import { Clock, Eye, FileCheck2, Send, Upload } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { KpiCard } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { useSelection, useServerList } from "@/features/batches/hooks";
import { errorText } from "@/features/batches/types";
import { filterQuery } from "@/features/exam-batches/types";
import { momentText } from "@/features/translations/types";
import { invitationsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { BulkUploadModal } from "./BulkUploadModal";
import { InvitationDrawer } from "./InvitationDrawer";
import { STATUS_LABELS, STATUS_TONES, type NO_FILTERS, type InvitationRow, type InvitationStatus, type InvitationSummary } from "./types";

/** The API accepts this many students at once. */
const MAX_STUDENTS = 100;
const CARDS = [
  { key: "pending", status: "PENDING", tone: "amber", icon: <Clock className="h-4 w-4" /> },
  { key: "requested", status: "REQUESTED", tone: "indigo", icon: <Send className="h-4 w-4" /> },
  { key: "received", status: "RECEIVED", tone: "emerald", icon: <FileCheck2 className="h-4 w-4" /> },
] as const;
const isPending = ({ status }: InvitationRow) => status === "PENDING";
const shownDay = (iso: string | null) => (iso ? iso.split("-").reverse().join("-") : "—");

export function Invitations({ initialFilters }: { initialFilters: typeof NO_FILTERS }) {
  const toast = useToast();
  const list = useServerList<InvitationRow, typeof NO_FILTERS>(invitationsApi.list, initialFilters, filterQuery);
  const selection = useSelection(list.rows, ({ applicationId }) => applicationId, isPending);
  const [summary, setSummary] = useState<InvitationSummary | null>(null);
  const [viewing, setViewing] = useState<InvitationRow | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadSummary = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<InvitationSummary>(await invitationsApi.summary());
      if (run.isCurrent()) setSummary(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the totals", errorText(error));
    }
  }, [toast]);
  const reloadSummary = useLiveData(loadSummary);
  const refresh = () => {
    selection.clear();
    void list.reload();
    void reloadSummary();
  };

  const request = async (applicationIds: string[]) => {
    setBusy(true);
    try {
      await invitationsApi.setStatus(applicationIds, "PENDING", "REQUESTED");
      toast.success(applicationIds.length === 1 ? "Marked as Request Sent" : `${applicationIds.length} students marked as Request Sent`);
    } catch (error) {
      toast.error("Nothing was saved", errorText(error));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const columns: Column<InvitationRow>[] = [
    { key: "registrationId", header: "Student ID", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
    { key: "fullName", header: "Student Name", render: (r) => <span className="font-medium text-ink">{r.fullName}</span> },
    { key: "phone", header: "Mobile", render: (r) => r.phone },
    { key: "college", header: "College", render: (r) => <div><p>{r.college}</p><p className="text-xs text-ink-muted">{r.country}</p></div> },
    {
      key: "status",
      header: "Invitation Status",
      render: (r) => (
        <div className="space-y-1 whitespace-nowrap">
          <Badge tone={STATUS_TONES[r.status]}>{STATUS_LABELS[r.status]}</Badge>
          {r.rejected ? <p className="text-xs text-rose-600">Refused by the college</p> : r.status !== "PENDING" && <p className="text-xs text-ink-muted">{momentText(r.statusAt)}</p>}
        </div>
      ),
    },
    { key: "letter", header: "Letter", render: (r) => (r.hasFile ? <span className="text-emerald-700">Uploaded</span> : r.status === "RECEIVED" ? <span className="text-amber-700">Not uploaded</span> : "—") },
    { key: "entryDate", header: "Entry Date", className: "whitespace-nowrap", render: (r) => shownDay(r.entryDate) },
    { key: "expiryDate", header: "Expiry Date", className: "whitespace-nowrap", render: (r) => shownDay(r.expiryDate) },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="soft" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setViewing(r)}>View</Button>
          {isPending(r) && <Button size="sm" disabled={busy} title="Mark Request Sent" aria-label={`Mark the request of ${r.fullName} as sent`} icon={<Send className="h-3.5 w-3.5" />} onClick={() => void request([r.applicationId])} />}
        </div>
      ),
    },
  ];
  const tooMany = selection.ids.length > MAX_STUDENTS;

  return (
    <>
      <PageHeader
        title="Apply for Invitation"
        subtitle="Students whose exam is completed. Record the request to the college, then upload the letters it sends."
        actions={<Button icon={<Upload className="h-4 w-4" />} onClick={() => setUploading(true)}>Upload Invitations</Button>}
      />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {CARDS.map(({ key, status, tone, icon }) => {
          const active = list.filters.status === status;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => list.setFilters({ ...list.filters, status: active ? "" : status })}
              className={cn("rounded-card text-left transition focus:outline-none focus:ring-2 focus:ring-brand/25", active && "ring-2 ring-brand/40")}
            >
              <KpiCard label={STATUS_LABELS[status]} value={summary?.[key] ?? "—"} tone={tone} icon={icon} />
            </button>
          );
        })}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:max-w-4xl">
        <Input label="Search" placeholder="Name, student ID or mobile…" value={list.filters.search} onChange={(event) => list.setFilters({ ...list.filters, search: event.target.value })} />
        <Select
          label="College"
          value={list.filters.collegeId}
          options={[{ value: "", label: "All" }, ...(summary?.colleges ?? []).map(({ id, name }) => ({ value: id, label: name })).sort((a, b) => a.label.localeCompare(b.label))]}
          onChange={(event) => list.setFilters({ ...list.filters, collegeId: event.target.value })}
        />
        <Select
          label="Invitation Status"
          value={list.filters.status}
          options={[{ value: "", label: "All" }, ...(Object.keys(STATUS_LABELS) as InvitationStatus[]).map((value) => ({ value, label: STATUS_LABELS[value] }))]}
          onChange={(event) => list.setFilters({ ...list.filters, status: event.target.value })}
        />
      </div>

      {selection.ids.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-brand/20 bg-brand-soft/50 px-4 py-2.5">
          <span className="text-sm font-medium text-ink">{selection.ids.length} selected</span>
          {tooMany && <span className="text-xs text-rose-600">Select up to {MAX_STUDENTS} at a time.</span>}
          <Button size="sm" variant="ghost" className="ml-auto" disabled={busy} onClick={selection.clear}>Clear</Button>
          <Button size="sm" loading={busy} disabled={tooMany} icon={<Send className="h-3.5 w-3.5" />} onClick={() => void request(selection.ids)}>Mark Request Sent</Button>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={({ applicationId }) => applicationId}
        loading={list.loading}
        selectable
        selectedIds={selection.ids}
        isRowSelectable={isPending}
        onToggleRow={selection.toggle}
        onToggleAll={selection.toggleAll}
        emptyTitle="No students found"
        emptyDescription="Students appear here when their exam is marked Passed."
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />

      {viewing && (
        <InvitationDrawer
          row={viewing}
          onClose={() => setViewing(null)}
          onChanged={(row) => {
            setViewing(row);
            refresh();
          }}
        />
      )}
      {uploading && <BulkUploadModal onClose={() => setUploading(false)} onChanged={refresh} />}
    </>
  );
}

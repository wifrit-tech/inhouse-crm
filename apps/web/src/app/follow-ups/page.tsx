"use client";

import React, { useCallback, useState } from "react";
import { CalendarClock, CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/ToastProvider";
import { useAuth } from "@/components/AuthProvider";
import { leadsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import type { FollowUpRecord } from "@/lib/types";
import { CallResultBadge, CallResultFields, EMPTY_CALL_RESULT, callResultBody, callResultError } from "@/features/leads/callResult";
import { optionName, useLeadOptions } from "@/features/leads/leadOptions";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const PAGE_SIZE = 50;

export default function FollowUpsPage() {
  const toast = useToast();
  const { can } = useAuth();
  const lists = useLeadOptions();
  const [items, setItems] = useState<FollowUpRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<FollowUpRecord | null>(null);
  const [action, setAction] = useState("COMPLETE");
  const [bucket, setBucket] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [result, setResult] = useState(EMPTY_CALL_RESULT);
  const [nextDate, setNextDate] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const res = await leadsApi.listAllFollowUps({ page, limit: PAGE_SIZE, bucket: bucket || undefined });
      if (!run.isCurrent()) return;
      const list = unwrapList<FollowUpRecord>(res);
      setItems(list.items);
      setTotal(Number(list.meta?.total ?? list.items.length));
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Failed to load follow-ups", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [bucket, page, toast]);

  const reload = useLiveData(load);

  const submitAction = async () => {
    if (!active) return;
    if (action === "RESCHEDULE" && (!nextDate || new Date(nextDate).getTime() <= Date.now())) {
      toast.error("Please select a future date & time");
      return;
    }
    const problem = action === "COMPLETE" ? callResultError(result) : null;
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> =
        action === "RESCHEDULE"
          ? { action: "RESCHEDULE", scheduledAt: new Date(nextDate).toISOString(), ...(notes.trim() ? { notes: notes.trim() } : {}) }
          : action === "CANCEL"
            ? { action: "CANCEL", ...(notes.trim() ? { notes: notes.trim() } : {}) }
            : callResultBody(result);
      await leadsApi.updateFollowUp(active.leadId, active.id, body);
      toast.success("Follow-up updated");
      setActive(null);
      setNotes("");
      setNextDate("");
      void reload();
    } catch (err) {
      toast.error("Update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<FollowUpRecord>[] = [
    {
      key: "lead",
      header: "Lead",
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.lead?.name || r.leadId}</p>
          <p className="text-xs text-ink-muted">{r.lead?.phone || ""}</p>
        </div>
      ),
    },
    { key: "type", header: "Type", render: (r) => optionName(lists?.followUpTypes, r.type || "CALL", r.type || "CALL") },
    { key: "scheduled", header: "Scheduled At", render: (r) => formatDateTime(r.scheduledAt) },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.isOverdue ? "OVERDUE" : r.status} />,
    },
    { key: "result", header: "Result", render: (r) => <CallResultBadge outcome={r.callOutcome} response={r.leadResponse} /> },
    { key: "notes", header: "Notes", render: (r) => <span className="line-clamp-1 max-w-xs text-xs text-ink-secondary">{r.notes || "—"}</span> },
    {
      key: "actions",
      header: "Action",
      render: (r) => r.status !== "PENDING" && r.status !== "MISSED" ? null : (
        <Button
          size="sm"
          variant="soft"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
            setResult(EMPTY_CALL_RESULT);
            setNotes("");
            setNextDate("");
            setAction(r.status === "MISSED" ? "RESCHEDULE" : "COMPLETE");
            setActive(r);
          }}
        >
          Update
        </Button>
      ),
    },
  ];

  return (
    <AppShell>
      <PageHeader
        title="Follow-ups"
        subtitle="Manage scheduled calls, WhatsApp check-ins, and reschedule pending follow-ups."
        actions={
          <Button variant="secondary" icon={<CalendarClock className="h-4 w-4" />} onClick={reload}>
            Refresh
          </Button>
        }
      />

      <Tabs
        className="mb-4"
        active={bucket}
        onChange={(id) => {
          setBucket(id);
          setPage(1);
        }}
        items={[
          { id: "", label: "All" },
          { id: "today", label: "Today" },
          { id: "overdue", label: "Overdue" },
          { id: "upcoming", label: "Upcoming" },
        ]}
      />

      <DataTable
        columns={can("leads:update") ? columns : columns.filter((column) => column.key !== "actions")}
        rows={items}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No follow-ups scheduled"
        emptyDescription="Open a lead drawer to schedule a follow-up call."
      />

      {total > PAGE_SIZE && (
        <nav aria-label="Follow-up pagination" className="mt-4 flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-xs text-ink-secondary">Page {page} of {Math.ceil(total / PAGE_SIZE)}</span>
          <Button variant="secondary" size="sm" disabled={loading || page >= Math.ceil(total / PAGE_SIZE)} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}

      <Modal
        open={Boolean(active)}
        onClose={() => setActive(null)}
        title="Update Follow-up"
        subtitle={active?.lead?.name || ""}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setActive(null)}>Cancel</Button>
            <Button loading={saving} onClick={submitAction}>Save Decision</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select
            label="Action"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            options={[
              // The API only completes pending follow-ups; a missed one is rescheduled first.
              ...(active?.status === "MISSED" ? [] : [{ value: "COMPLETE", label: "Mark Complete" }]),
              { value: "RESCHEDULE", label: "Reschedule" },
              { value: "CANCEL", label: "Cancel" },
            ]}
          />
          {action === "COMPLETE" ? (
            <CallResultFields value={result} onChange={setResult} />
          ) : (
            <>
              {action === "RESCHEDULE" && (
                <Input
                  label="New Scheduled Date & Time"
                  type="datetime-local"
                  required
                  value={nextDate}
                  onChange={(e) => setNextDate(e.target.value)}
                />
              )}
              <Textarea label="Remarks / Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </>
          )}
        </div>
      </Modal>
    </AppShell>
  );
}

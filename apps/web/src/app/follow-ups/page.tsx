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
import { useToast } from "@/components/ui/ToastProvider";
import { useAuth } from "@/components/AuthProvider";
import { leadsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import type { FollowUpRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export default function FollowUpsPage() {
  const toast = useToast();
  const { can } = useAuth();
  const [items, setItems] = useState<FollowUpRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<FollowUpRecord | null>(null);
  const [action, setAction] = useState("COMPLETE");
  const [outcome, setOutcome] = useState("CALL_PICKUP");
  const [outcomeReason, setOutcomeReason] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const res = await leadsApi.listAllFollowUps({ page: 1, limit: 50 });
      if (run.isCurrent()) setItems(unwrapList<FollowUpRecord>(res).items);
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Failed to load follow-ups", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [toast]);

  const reload = useLiveData(load);

  const submitAction = async () => {
    if (!active) return;
    if (action === "RESCHEDULE" && (!nextDate || new Date(nextDate).getTime() <= Date.now())) {
      toast.error("Please select a future date & time");
      return;
    }
    if (action === "COMPLETE" && outcome === "OTHER" && !outcomeReason.trim()) {
      toast.error("Outcome reason is required for Other");
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> =
        action === "RESCHEDULE"
          ? { action: "RESCHEDULE", scheduledAt: new Date(nextDate).toISOString(), ...(notes.trim() ? { notes: notes.trim() } : {}) }
          : action === "CANCEL"
            ? { action: "CANCEL", ...(notes.trim() ? { notes: notes.trim() } : {}) }
            : {
                action: "COMPLETE",
                callOutcome: outcome,
                ...(outcome === "OTHER" ? { outcomeReason: outcomeReason.trim() } : {}),
                ...(outcome === "CALL_PICKUP" && notes.trim() ? { notes: notes.trim() } : {}),
                ...(nextDate && outcome !== "NUMBER_DOES_NOT_EXIST" && outcome !== "LEAD_DECLINE"
                  ? { nextScheduledAt: new Date(nextDate).toISOString() }
                  : {}),
              };
      await leadsApi.updateFollowUp(active.leadId, active.id, body);
      toast.success("Follow-up updated");
      setActive(null);
      setNotes("");
      setNextDate("");
      setOutcomeReason("");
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
    { key: "type", header: "Type", render: (r) => r.type || "CALL" },
    { key: "scheduled", header: "Scheduled At", render: (r) => formatDateTime(r.scheduledAt) },
    {
      key: "status",
      header: "Status",
      render: (r) => <StatusBadge status={r.isOverdue ? "OVERDUE" : r.status} />,
    },
    { key: "notes", header: "Notes", render: (r) => <span className="line-clamp-1 max-w-xs text-xs text-ink-secondary">{r.notes || "—"}</span> },
    {
      key: "actions",
      header: "Action",
      render: (r) => (
        <Button
          size="sm"
          variant="soft"
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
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

      <DataTable
        columns={can("leads:update") ? columns : columns.filter((column) => column.key !== "actions")}
        rows={items}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No follow-ups scheduled"
        emptyDescription="Open a lead drawer to schedule a follow-up call."
      />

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
              { value: "COMPLETE", label: "Mark Complete" },
              { value: "RESCHEDULE", label: "Reschedule" },
              { value: "CANCEL", label: "Cancel" },
            ]}
          />
          {action === "COMPLETE" && (
            <>
              <Select
                label="Call Outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                options={[
                  { value: "CALL_PICKUP", label: "Call Pickup" },
                  { value: "SWITCH_OFF", label: "Switch Off" },
                  { value: "NOT_REACHABLE", label: "Not Reachable" },
                  { value: "NOT_ANSWERING", label: "Not Answering" },
                  { value: "NUMBER_DOES_NOT_EXIST", label: "Number Does Not Exist" },
                  { value: "INCOMING_NOT_AVAILABLE", label: "Incoming Not Available" },
                  { value: "LEAD_DECLINE", label: "Lead Declined" },
                  { value: "OTHER", label: "Other" },
                ]}
              />
              {outcome === "OTHER" && (
                <Input label="Outcome Reason" required value={outcomeReason} onChange={(e) => setOutcomeReason(e.target.value)} />
              )}
            </>
          )}
          {action !== "CANCEL" && (
            <Input
              label={action === "RESCHEDULE" ? "New Scheduled Date & Time" : "Next Follow-up (Optional)"}
              type="datetime-local"
              required={action === "RESCHEDULE"}
              value={nextDate}
              onChange={(e) => setNextDate(e.target.value)}
            />
          )}
          <Textarea
            label="Remarks / Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Outcome summary…"
          />
        </div>
      </Modal>
    </AppShell>
  );
}

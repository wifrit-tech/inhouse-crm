"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarClock, Edit2, KeyRound, Phone, UserPlus } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Tabs } from "@/components/ui/Tabs";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { authApi, leadsApi } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import type { ActivityRecord, FollowUpRecord, LeadRecord } from "@/lib/types";

interface LeadDetailDrawerProps {
  lead: LeadRecord | null;
  onClose: () => void;
  onEdit: (lead: LeadRecord) => void;
  onChanged: () => void;
}

const CALL_OUTCOMES = [
  "CALL_PICKUP",
  "SWITCH_OFF",
  "NOT_REACHABLE",
  "NOT_ANSWERING",
  "NUMBER_DOES_NOT_EXIST",
  "INCOMING_NOT_AVAILABLE",
  "LEAD_DECLINE",
  "OTHER",
];

function activityDetail(a: ActivityRecord): string {
  if (a.description || a.notes) return a.description || a.notes || "";
  const meta = a.metadata;
  if (!meta || typeof meta !== "object") return "";
  const parts = Object.entries(meta)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k.replaceAll("_", " ")}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  return parts.join(" • ");
}

export function LeadDetailDrawer({
  lead,
  onClose,
  onEdit,
  onChanged,
}: LeadDetailDrawerProps) {
  const toast = useToast();
  const { session, can } = useAuth();
  const canUpdate = can("leads:update");
  const isInternal = session?.workspaceType === "INTERNAL";
  const [tab, setTab] = useState("overview");
  const [detail, setDetail] = useState<LeadRecord | null>(lead);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpRecord[]>([]);
  const [fuType, setFuType] = useState("CALL");
  const [fuDate, setFuDate] = useState("");
  const [fuNotes, setFuNotes] = useState("");
  const [savingFu, setSavingFu] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [studentPw, setStudentPw] = useState("");
  const [sendEmail, setSendEmail] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [fuActionFor, setFuActionFor] = useState<FollowUpRecord | null>(null);
  const [fuAction, setFuAction] = useState("COMPLETE");
  const [fuOutcome, setFuOutcome] = useState("CALL_PICKUP");
  const [fuOutcomeReason, setFuOutcomeReason] = useState("");
  const [fuActionNotes, setFuActionNotes] = useState("");
  const [fuActionDate, setFuActionDate] = useState("");
  const [savingFuAction, setSavingFuAction] = useState(false);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const [lRes, aRes] = await Promise.all([
        leadsApi.get(id),
        leadsApi.activities(id, { page: 1, limit: 30 }),
      ]);
      const lData = unwrapData<LeadRecord>(lRes);
      setDetail(lData);
      const act = unwrapList<ActivityRecord>(aRes);
      setActivities(act.items);
      const fups = (lData as unknown as { followUps?: FollowUpRecord[] })?.followUps;
      setFollowUps(Array.isArray(fups) ? fups : []);
    } catch (err) {
      toast.error("Could not load lead details", err instanceof Error ? err.message : "Error");
    }
  }, [toast]);

  useEffect(() => {
    if (lead) {
      setDetail(lead);
      setTab("overview");
      loadDetail(lead.id);
    }
  }, [lead, loadDetail]);

  const handleAddFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead || !fuDate || new Date(fuDate).getTime() <= Date.now()) {
      toast.error("Please select a future date & time");
      return;
    }
    setSavingFu(true);
    try {
      await leadsApi.addFollowUp(lead.id, {
        type: fuType,
        scheduledAt: new Date(fuDate).toISOString(),
        notes: fuNotes.trim() || undefined,
      });
      setFuDate("");
      setFuNotes("");
      toast.success("Follow-up scheduled");
      await loadDetail(lead.id);
      onChanged();
    } catch (err) {
      toast.error("Could not schedule follow-up", err instanceof Error ? err.message : "Error");
    } finally {
      setSavingFu(false);
    }
  };

  const handleRegisterStudent = async () => {
    if (!lead) return;
    setRegistering(true);
    try {
      await leadsApi.registerStudent(lead.id);
      toast.success("Student registered", "Lead has been converted to a student record.");
      await loadDetail(lead.id);
      onChanged();
    } catch (err) {
      toast.error("Registration failed", err instanceof Error ? err.message : "Error");
    } finally {
      setRegistering(false);
    }
  };

  const handleSetPassword = async () => {
    if (!lead || studentPw.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    setSavingPw(true);
    try {
      await authApi.setStudentPassword({
        leadId: lead.id,
        password: studentPw,
        sendByEmail: sendEmail,
      });
      setPwOpen(false);
      setStudentPw("");
      toast.success("Student portal password set");
    } catch (err) {
      toast.error("Could not set password", err instanceof Error ? err.message : "Error");
    } finally {
      setSavingPw(false);
    }
  };

  const submitFollowUpAction = async () => {
    if (!lead || !fuActionFor) return;
    if (fuAction === "COMPLETE" && fuOutcome === "OTHER" && !fuOutcomeReason.trim()) {
      toast.error("Outcome reason is required for Other");
      return;
    }
    if (fuAction === "RESCHEDULE" && (!fuActionDate || new Date(fuActionDate).getTime() <= Date.now())) {
      toast.error("Please select a future date & time");
      return;
    }
    setSavingFuAction(true);
    try {
      const body: Record<string, unknown> =
        fuAction === "RESCHEDULE"
          ? { action: "RESCHEDULE", scheduledAt: new Date(fuActionDate).toISOString(), ...(fuActionNotes.trim() ? { notes: fuActionNotes.trim() } : {}) }
          : {
              action: "COMPLETE",
              callOutcome: fuOutcome,
              ...(fuOutcome === "OTHER" ? { outcomeReason: fuOutcomeReason.trim() } : {}),
              ...(fuOutcome === "CALL_PICKUP" && fuActionNotes.trim() ? { notes: fuActionNotes.trim() } : {}),
              ...(fuActionDate && fuOutcome !== "NUMBER_DOES_NOT_EXIST" && fuOutcome !== "LEAD_DECLINE"
                ? { nextScheduledAt: new Date(fuActionDate).toISOString() }
                : {}),
            };
      await leadsApi.updateFollowUp(lead.id, fuActionFor.id, body);
      toast.success("Follow-up updated");
      setFuActionFor(null);
      setFuActionNotes("");
      setFuActionDate("");
      setFuOutcomeReason("");
      await loadDetail(lead.id);
      onChanged();
    } catch (err) {
      toast.error("Could not update follow-up", err instanceof Error ? err.message : "Error");
    } finally {
      setSavingFuAction(false);
    }
  };

  const current = detail || lead;
  // In INTERNAL workspaces the API accepts only the counsellor this lead is assigned to, not even an admin.
  const assignedToMe = Boolean(session) && (current?.assignedToId ?? current?.assignedTo?.id) === session?.user.id;
  const isLeadCounsellor = isInternal && session?.user.role === "COUNSELLOR" && assignedToMe;
  const canSetPassword = isInternal ? isLeadCounsellor : assignedToMe || can("students:write");
  const notesText = Array.isArray(current?.notes)
    ? current.notes.map((n) => n.content || "").filter(Boolean).join("\n")
    : current?.notes || "";

  return (
    <>
      <Drawer
        open={Boolean(lead)}
        onClose={onClose}
        title={current?.name || current?.fullName || "Lead Details"}
        subtitle={current?.phone || ""}
        headerExtra={<StatusBadge status={current?.status} />}
        width="lg"
      >
        {current && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {canUpdate && (
                <>
                  <Button size="sm" variant="secondary" icon={<Edit2 className="h-3.5 w-3.5" />} onClick={() => onEdit(current)}>
                    Edit Lead
                  </Button>
                  <Button size="sm" variant="soft" icon={<CalendarClock className="h-3.5 w-3.5" />} onClick={() => setTab("followups")}>
                    Log Follow-up
                  </Button>
                </>
              )}
              {canSetPassword && (
                <Button size="sm" variant="secondary" icon={<KeyRound className="h-3.5 w-3.5" />} onClick={() => setPwOpen(true)}>
                  Set Student Password
                </Button>
              )}
              {isLeadCounsellor && (
                <Button size="sm" loading={registering} icon={<UserPlus className="h-3.5 w-3.5" />} onClick={handleRegisterStudent}>
                  Register Student
                </Button>
              )}
            </div>

            <Tabs
              variant="underline"
              active={tab}
              onChange={setTab}
              items={[
                { id: "overview", label: "Overview" },
                { id: "activities", label: "Activities", count: activities.length },
                { id: "followups", label: "Follow-ups", count: followUps.length },
              ]}
            />

            {tab === "overview" && (
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Phone", current.phone],
                  ["Email", current.email],
                  ["Source", current.source],
                  ["State", current.state],
                  ["Course", current.course],
                  ["Campaign", current.campaign],
                  ["Area / Pincode", [current.areaName, current.pincode].filter(Boolean).join(" • ")],
                  ["Assigned To", current.assignedTo?.name],
                  ["Created", formatDateTime(current.createdAt)],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-xl border border-borderline bg-slate-50/70 p-3">
                    <p className="text-[11px] font-medium text-ink-muted">{label}</p>
                    <p className="mt-0.5 text-sm font-medium text-ink">{val || "—"}</p>
                  </div>
                ))}
                {notesText && (
                  <div className="sm:col-span-2 rounded-xl border border-borderline bg-slate-50/70 p-3">
                    <p className="text-[11px] font-medium text-ink-muted">Notes</p>
                    <p className="mt-0.5 whitespace-pre-line text-sm text-ink">{notesText}</p>
                  </div>
                )}
              </div>
            )}

            {tab === "activities" && (
              <div className="space-y-3">
                {activities.length === 0 ? (
                  <p className="py-8 text-center text-xs text-ink-muted">No activities recorded yet.</p>
                ) : (
                  <div className="relative space-y-4 border-l border-borderline pl-4">
                    {activities.map((a) => (
                      <div key={a.id} className="relative">
                        <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-brand ring-4 ring-white" />
                        <p className="text-xs font-semibold text-ink">
                          {(a.action || a.type || "Activity").replaceAll("_", " ")}
                        </p>
                        {activityDetail(a) && (
                          <p className="mt-0.5 text-xs text-ink-secondary">{activityDetail(a)}</p>
                        )}
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          {a.actor?.name || a.createdBy?.name || "System"} • {formatDateTime(a.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "followups" && (
              <div className="space-y-4">
                {canUpdate && <form
                  onSubmit={handleAddFollowUp}
                  className="space-y-3 rounded-xl border border-borderline bg-slate-50/60 p-4"
                >
                  <p className="text-xs font-semibold text-ink">Schedule Quick Follow-up</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Select
                      label="Type"
                      value={fuType}
                      onChange={(e) => setFuType(e.target.value)}
                      options={[
                        { value: "CALL", label: "Phone Call" },
                        { value: "WHATSAPP", label: "WhatsApp" },
                        { value: "EMAIL", label: "Email" },
                        { value: "MEETING", label: "Meeting" },
                      ]}
                    />
                    <Input
                      label="Scheduled Date & Time"
                      type="datetime-local"
                      required
                      value={fuDate}
                      onChange={(e) => setFuDate(e.target.value)}
                    />
                  </div>
                  <Textarea
                    label="Notes"
                    placeholder="What should be discussed?"
                    value={fuNotes}
                    onChange={(e) => setFuNotes(e.target.value)}
                    className="min-h-[64px]"
                  />
                  <Button type="submit" size="sm" loading={savingFu} icon={<Phone className="h-3.5 w-3.5" />}>
                    Save Follow-up
                  </Button>
                </form>}

                <div className="space-y-2">
                  {!canUpdate && followUps.length === 0 && (
                    <p className="py-8 text-center text-xs text-ink-muted">No follow-ups scheduled.</p>
                  )}
                  {followUps.map((f) => (
                    <div key={f.id} className="rounded-xl border border-borderline p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink">
                          {f.type || "Follow-up"} • {formatDateTime(f.scheduledAt)}
                        </span>
                        <StatusBadge status={f.status} />
                      </div>
                      {f.notes && <p className="mt-1 text-xs text-ink-secondary">{f.notes}</p>}
                      {canUpdate && (!f.status || f.status === "PENDING") && (
                        <div className="mt-2 flex gap-2">
                          <Button size="sm" variant="soft" onClick={() => { setFuAction("COMPLETE"); setFuActionFor(f); }}>
                            Complete
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => { setFuAction("RESCHEDULE"); setFuActionFor(f); }}>
                            Reschedule
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <Modal
        open={Boolean(fuActionFor)}
        onClose={() => setFuActionFor(null)}
        title="Update Follow-up"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={savingFuAction} onClick={() => setFuActionFor(null)}>Cancel</Button>
            <Button loading={savingFuAction} onClick={submitFollowUpAction}>Save Decision</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select
            label="Action"
            value={fuAction}
            onChange={(e) => setFuAction(e.target.value)}
            options={[
              { value: "COMPLETE", label: "Mark Complete" },
              { value: "RESCHEDULE", label: "Reschedule" },
            ]}
          />
          {fuAction === "COMPLETE" && (
            <>
              <Select
                label="Call Outcome"
                value={fuOutcome}
                onChange={(e) => setFuOutcome(e.target.value)}
                options={CALL_OUTCOMES.map((o) => ({ value: o, label: o.replaceAll("_", " ") }))}
              />
              {fuOutcome === "OTHER" && (
                <Input label="Outcome Reason" required value={fuOutcomeReason} onChange={(e) => setFuOutcomeReason(e.target.value)} />
              )}
            </>
          )}
          <Input
            label={fuAction === "RESCHEDULE" ? "New Scheduled Date & Time" : "Next Follow-up (Optional)"}
            type="datetime-local"
            required={fuAction === "RESCHEDULE"}
            value={fuActionDate}
            onChange={(e) => setFuActionDate(e.target.value)}
          />
          <Textarea label="Notes" value={fuActionNotes} onChange={(e) => setFuActionNotes(e.target.value)} />
        </div>
      </Modal>

      <Modal
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        title="Set Student Portal Password"
        subtitle="Creates or updates the student login credentials for this lead."
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={savingPw} onClick={() => setPwOpen(false)}>Cancel</Button>
            <Button loading={savingPw} onClick={handleSetPassword}>Save Password</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Temporary Password (min 6 chars)"
            type="password"
            value={studentPw}
            onChange={(e) => setStudentPw(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs text-ink-secondary">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
              className="rounded border-slate-300 text-brand"
            />
            Send credentials by email
          </label>
        </div>
      </Modal>
    </>
  );
}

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
import { leadsApi } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate, formatDateTime, humanizeEnum } from "@/lib/cn";
import { isOrgAdmin } from "@/lib/nav-access";
import { StudentLoginDialog } from "./StudentLoginDialog";
import { CallResultBadge, CallResultFields, EMPTY_CALL_RESULT, callResultBody, callResultError } from "./callResult";
import type { ActivityRecord, FollowUpRecord, LeadRecord } from "@/lib/types";

interface LeadDetailDrawerProps {
  lead: LeadRecord | null;
  onClose: () => void;
  onEdit: (lead: LeadRecord) => void;
  onChanged: () => void;
}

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
  const [loginOpen, setLoginOpen] = useState(false);
  const [fuActionFor, setFuActionFor] = useState<FollowUpRecord | null>(null);
  const [fuAction, setFuAction] = useState("COMPLETE");
  const [fuResult, setFuResult] = useState(EMPTY_CALL_RESULT);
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
      setLoginOpen(false);
      loadDetail(lead.id);
    }
  }, [lead, loadDetail]);

  const openFollowUpAction = (followUp: FollowUpRecord, action: string) => {
    setFuResult(EMPTY_CALL_RESULT);
    setFuActionNotes("");
    setFuActionDate("");
    setFuAction(action);
    setFuActionFor(followUp);
  };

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
      toast.success("Student registered", "Now set a temporary password and send the login details.");
      await loadDetail(lead.id);
      setLoginOpen(true);
      onChanged();
    } catch (err) {
      toast.error("Registration failed", err instanceof Error ? err.message : "Error");
    } finally {
      setRegistering(false);
    }
  };

  const submitFollowUpAction = async () => {
    if (!lead || !fuActionFor) return;
    const problem = fuAction === "COMPLETE" ? callResultError(fuResult) : null;
    if (problem) {
      toast.error(problem);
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
          : callResultBody(fuResult);
      await leadsApi.updateFollowUp(lead.id, fuActionFor.id, body);
      toast.success("Follow-up updated");
      setFuActionFor(null);
      setFuActionNotes("");
      setFuActionDate("");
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
  const student = current?.studentProfiles?.[0];
  const loginStatus = student?.loginStatus;
  const canSendLogin = loginStatus === "TEMPORARY" && isInternal && (isLeadCounsellor || isOrgAdmin(session));
  const canSetPassword = isLeadCounsellor && loginStatus !== "TEMPORARY" && loginStatus !== "CANCELLED";
  const notesText = Array.isArray(current?.notes)
    ? current.notes.map((n) => n.content || "").filter(Boolean).join("\n")
    : current?.notes || "";

  const detailSections: Array<{ title: string; fields: Array<[string, React.ReactNode]> }> = current ? [
    {
      title: "Contact",
      fields: [
        ["Phone", current.phone],
        ["Alternate Phone", current.alternatePhone],
        ["Email", current.email],
        ["Address", current.address],
        ["City", current.city],
        ["State", current.state],
        ["Area / Pincode", [current.areaName, current.pincode].filter(Boolean).join(" • ")],
      ],
    },
    {
      title: "Student",
      fields: [
        ["Parent Name", current.parentName],
        ["Date of Birth", current.dateOfBirth && formatDate(current.dateOfBirth)],
        ["Gender", current.gender && humanizeEnum(current.gender)],
        ["NEET Score", current.neetScore?.toString()],
        ["H.S. Score", current.hsScore != null ? `${current.hsScore}%` : null],
        ["H.S. Pass Year", current.hsPassYear?.toString()],
      ],
    },
    {
      title: "Lead",
      fields: [
        ["Source", current.source && humanizeEnum(current.source)],
        ["Campaign", current.campaign],
        ...(current.youTuberName ? [["YouTuber", current.youTuberName] as [string, React.ReactNode]] : []),
        ["Course", current.course],
        ["Purpose", current.purpose && [humanizeEnum(current.purpose), current.purposeNote].filter(Boolean).join(" — ")],
        ["Priority", current.priority && humanizeEnum(current.priority)],
        ["Branch", current.branchName],
        ["Assigned To", current.assignedTo?.name],
        ["Enquiry Date", current.enquiryDate && formatDate(current.enquiryDate)],
        ["Next Follow-up", current.nextFollowUpAt && formatDateTime(current.nextFollowUpAt)],
        ["Created", formatDateTime(current.createdAt)],
        ...(current.lostReason ? [["Lost Reason", current.lostReason] as [string, React.ReactNode]] : []),
      ],
    },
  ] : [];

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
              {student && (canSendLogin || canSetPassword) && (
                <Button size="sm" variant="secondary" icon={<KeyRound className="h-3.5 w-3.5" />} onClick={() => setLoginOpen(true)}>
                  {canSendLogin ? "Resend Login Details" : loginStatus === "SET_BY_STUDENT" ? "Reset Password" : "Set Temporary Password"}
                </Button>
              )}
              {isLeadCounsellor && current.studentProfiles && !student && (
                <Button size="sm" loading={registering} icon={<UserPlus className="h-3.5 w-3.5" />} onClick={handleRegisterStudent}>
                  Register Student
                </Button>
              )}
            </div>
            {student && (
              <p className="text-xs text-ink-secondary">
                Registered · {student.registrationId || "—"}
                {loginStatus === "SET_BY_STUDENT" && " · Password set by student"}
                {loginStatus === "EXPIRED" && " · Temporary password expired"}
                {loginStatus === "CANCELLED" && " · Registration cancelled"}
              </p>
            )}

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
              <div className="space-y-5">
                {detailSections.map((section) => (
                  <section key={section.title}>
                    <h3 className="mb-2 text-xs font-semibold text-ink">{section.title}</h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {section.fields.map(([label, val]) => (
                        <div key={label} className="rounded-xl border border-borderline bg-slate-50/70 p-3">
                          <p className="text-[11px] font-medium text-ink-muted">{label}</p>
                          <p className="mt-0.5 break-words text-sm font-medium text-ink">{val || "—"}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
                {current.assignments && current.assignments.length > 0 && (
                  <section>
                    <h3 className="mb-2 text-xs font-semibold text-ink">Assignment History</h3>
                    <ul className="space-y-2">
                      {current.assignments.map((a) => (
                        <li key={a.id} className="rounded-xl border border-borderline p-3 text-xs text-ink-secondary">
                          <span className="font-medium text-ink">{a.fromEmployee?.name || "Unassigned"} → {a.toEmployee?.name || "Unassigned"}</span>
                          <span className="block">By {a.assigner?.name || "System"} • {formatDateTime(a.createdAt)}</span>
                          {a.reason && <span className="block">{a.reason}</span>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {notesText && (
                  <div className="rounded-xl border border-borderline bg-slate-50/70 p-3">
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
                        <span className="flex flex-wrap justify-end gap-1.5">
                          <CallResultBadge outcome={f.callOutcome} response={f.leadResponse} />
                          <StatusBadge status={f.isOverdue ? "OVERDUE" : f.status} />
                        </span>
                      </div>
                      {f.outcomeReason && <p className="mt-1 text-xs text-ink-secondary">Reason: {f.outcomeReason}</p>}
                      {f.notes && <p className="mt-1 text-xs text-ink-secondary">{f.notes}</p>}
                      {canUpdate && (!f.status || f.status === "PENDING" || f.status === "MISSED") && (
                        <div className="mt-2 flex gap-2">
                          {f.status !== "MISSED" && (
                            <Button size="sm" variant="soft" onClick={() => openFollowUpAction(f, "COMPLETE")}>
                              Complete
                            </Button>
                          )}
                          <Button size="sm" variant="secondary" onClick={() => openFollowUpAction(f, "RESCHEDULE")}>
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
              // The API only completes pending follow-ups; a missed one is rescheduled first.
              ...(fuActionFor?.status === "MISSED" ? [] : [{ value: "COMPLETE", label: "Mark Complete" }]),
              { value: "RESCHEDULE", label: "Reschedule" },
            ]}
          />
          {fuAction === "COMPLETE" ? (
            <CallResultFields value={fuResult} onChange={setFuResult} />
          ) : (
            <>
              <Input
                label="New Scheduled Date & Time"
                type="datetime-local"
                required
                value={fuActionDate}
                onChange={(e) => setFuActionDate(e.target.value)}
              />
              <Textarea label="Notes" value={fuActionNotes} onChange={(e) => setFuActionNotes(e.target.value)} />
            </>
          )}
        </div>
      </Modal>

      {loginOpen && current && student && (
        <StudentLoginDialog
          lead={current}
          student={student}
          canSet={isLeadCounsellor}
          onClose={() => setLoginOpen(false)}
          onChanged={() => loadDetail(current.id)}
        />
      )}
    </>
  );
}

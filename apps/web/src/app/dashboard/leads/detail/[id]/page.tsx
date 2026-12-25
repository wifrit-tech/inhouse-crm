"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  leadRegistrationAccess,
  workspaceApi,
  type Employee,
  type Lead,
  type WorkspaceProfile,
} from "../../../../../lib/crm-workspace";
import { safeUserMessage, useToast } from "../../../../../components/ui";

type LeadDetail = Lead & {
  studentProfiles?: Array<{ id: string; registrationId?: string | null }>;
  assignedTo?: Employee | null;
  assignments?: Array<{
    id: string;
    createdAt: string;
    reason?: string | null;
    fromEmployee?: { name: string } | null;
    toEmployee?: { name: string } | null;
    assigner?: { name: string } | null;
  }>;
  followUps?: Array<{
    id: string;
    type: string;
    status: string;
    scheduledAt: string;
    notes?: string | null;
    callOutcome?: string | null;
    employee?: { name: string } | null;
  }>;
};

export default function LeadDetailPage() {
  const toast = useToast();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const leadId = Array.isArray(params.id) ? params.id[0] : params.id;
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [counsellors, setCounsellors] = useState<Employee[]>([]);
  const [profile, setProfile] = useState<WorkspaceProfile | null>(null);
  const [assignedToId, setAssignedToId] = useState("");
  const [followUpType, setFollowUpType] = useState("CALL");
  const [callOutcome, setCallOutcome] = useState("");
  const [outcomeReason, setOutcomeReason] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const can = (permission: string) =>
    Boolean(
      profile?.permissions[permission] &&
      profile.permissions[permission] !== "NONE",
    );

  const load = useCallback(async () => {
    if (!leadId) return;
    setLoading(true);
    setError("");
    try {
      const [leadResult, userResult] = await Promise.all([
        workspaceApi.getLead(leadId),
        workspaceApi.currentUser(),
      ]);
      const fetchedLead = leadResult.data as LeadDetail;
      const currentUser = userResult.data as WorkspaceProfile;
      setLead(fetchedLead);
      setAssignedToId(fetchedLead.assignedToId ?? "");
      setProfile(currentUser);
      if (
        currentUser.permissions["leads:assign"] &&
        currentUser.permissions["leads:assign"] !== "NONE"
      ) {
        const employees = await workspaceApi.assignableCounsellors();
        setCounsellors((employees.data as Employee[]) ?? []);
      } else {
        setCounsellors([]);
      }
    } catch (reason) {
      setLead(null);
      setError(safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not load lead details."));
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, reloadKey]);

  const saveAssignment = async () => {
    if (!lead || !assignedToId) return;
    setSaving(true);
    setError("");
    try {
      await workspaceApi.assignLead(lead.id, assignedToId);
      toast({ title: "Lead assigned.", tone: "success" });
      setReloadKey((value) => value + 1);
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not assign this lead."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const addFollowUp = async () => {
    if (!lead || !scheduledAt) return;
    setSaving(true);
    setError("");
    try {
      await workspaceApi.scheduleFollowUp(lead.id, {
        type: followUpType,
        scheduledAt: new Date(scheduledAt).toISOString(),
        ...(followUpType === "CALL" && callOutcome
          ? {
              callOutcome,
              ...(callOutcome === "OTHER" ? { outcomeReason } : {}),
            }
          : {}),
        ...(followUpType !== "CALL" || callOutcome === "CALL_PICKUP"
          ? { notes }
          : {}),
      });
      setScheduledAt("");
      setNotes("");
      setCallOutcome("");
      setOutcomeReason("");
      toast({ title: "Call or follow-up saved.", tone: "success" });
      setReloadKey((value) => value + 1);
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not save the call or follow-up."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return (
      <main className="mx-auto max-w-7xl p-6 text-slate-500">
        Loading lead details…
      </main>
    );
  if (error && !lead)
    return (
      <main className="mx-auto max-w-2xl p-8 text-center">
        <p role="alert" className="mb-4 text-rose-700">
          {error}
        </p>
        <button
          className="rounded-lg bg-teal-700 px-4 py-2 text-white"
          onClick={() => setReloadKey((value) => value + 1)}
        >
          Retry
        </button>
      </main>
    );
  if (!lead) return null;
  const registrationAccess = leadRegistrationAccess(profile, lead);

  return (
    <main className="mx-auto max-w-7xl space-y-5 p-5 md:p-9">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-semibold tracking-tight">Lead details</h1>
        <button
          className="text-sm text-teal-800 hover:underline"
          onClick={() => router.back()}
        >
          Back to leads
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </p>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-xl font-semibold">{lead.name}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Email" value={lead.email} />
          <Info label="Phone" value={lead.phone} />
          <Info label="Course" value={lead.course} />
          <Info label="Source" value={lead.source} />
          <Info label="Status" value={lead.status?.replaceAll("_", " ")} />
          <Info
            label="Assigned counsellor"
            value={lead.assignedTo?.name ?? "Unassigned"}
          />
          <Info
            label="Created"
            value={
              lead.createdAt ? new Date(lead.createdAt).toLocaleString() : "—"
            }
          />
          <Info
            label="Next follow-up"
            value={
              lead.nextFollowUpAt
                ? new Date(lead.nextFollowUpAt).toLocaleString()
                : "—"
            }
          />
        </div>
      </section>

      {can("leads:assign") && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-3 font-semibold">Assign counsellor</h2>
          <div className="flex flex-wrap gap-3">
            <select
              className="min-w-64 rounded-lg border border-slate-300 px-3 py-2"
              value={assignedToId}
              onChange={(event) => setAssignedToId(event.target.value)}
            >
              <option value="">Select a counsellor</option>
              {counsellors.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}
                </option>
              ))}
            </select>
            <button
              disabled={
                saving || !assignedToId || assignedToId === lead.assignedToId
              }
              className="rounded-lg bg-teal-700 px-4 py-2 text-white disabled:opacity-50"
              onClick={() => void saveAssignment()}
            >
              {saving ? "Saving…" : "Assign"}
            </button>
          </div>
        </section>
      )}

      {(lead.assignments?.length ?? 0) > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-3 font-semibold">Assignment history</h2>
          <ul className="space-y-2 text-sm text-slate-600">
            {lead.assignments!.map((assignment) => (
              <li key={assignment.id}>
                {new Date(assignment.createdAt).toLocaleString()}:{" "}
                {assignment.fromEmployee?.name ?? "Unassigned"} →{" "}
                {assignment.toEmployee?.name ?? "—"} by{" "}
                {assignment.assigner?.name ?? "—"}
                {assignment.reason ? ` · ${assignment.reason}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 font-semibold">Call history and follow-ups</h2>
        {lead.followUps?.length ? (
          <ul className="mb-5 divide-y divide-slate-100">
            {lead.followUps.map((item) => (
              <li key={item.id} className="py-3 text-sm">
                <div className="font-medium">
                  {item.type.replaceAll("_", " ")} ·{" "}
                  {new Date(item.scheduledAt).toLocaleString()} · {item.status}
                </div>
                <div className="text-slate-600">
                  {item.callOutcome?.replaceAll("_", " ") ?? "Pending"}
                  {item.notes ? ` — ${item.notes}` : ""}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-5 text-sm text-slate-500">
            No calls or follow-ups recorded yet.
          </p>
        )}
        {can("leads:update") && (
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              className="rounded-lg border border-slate-300 px-3 py-2"
              value={followUpType}
              onChange={(event) => {
                setFollowUpType(event.target.value);
                setCallOutcome("");
                setOutcomeReason("");
              }}
            >
              <option value="CALL">Call</option>
              <option value="EMAIL">Email</option>
              <option value="WHATSAPP">WhatsApp</option>
              <option value="MEETING">Meeting</option>
              <option value="SECOND_CALL">Second call</option>
            </select>
            {followUpType === "CALL" && (
              <select
                aria-label="Result"
                className="rounded-lg border border-slate-300 px-3 py-2"
                value={callOutcome}
                onChange={(event) => {
                  setCallOutcome(event.target.value);
                  setOutcomeReason("");
                }}
              >
                <option value="">Select result (optional)</option>
                <option value="CALL_PICKUP">Call Pickup</option>
                <option value="SWITCH_OFF">Switch Off</option>
                <option value="NOT_REACHABLE">Not Reachable</option>
                <option value="NOT_ANSWERING">Not Answering</option>
                <option value="NUMBER_DOES_NOT_EXIST">
                  Number Does Not Exist
                </option>
                <option value="INCOMING_NOT_AVAILABLE">
                  Incoming Not Available
                </option>
                <option value="LEAD_DECLINE">Lead Decline</option>
                <option value="OTHER">Other</option>
              </select>
            )}
            <label className="text-sm text-slate-600 sm:col-span-2">
              {followUpType === "CALL" && callOutcome
                ? "Reschedule date and time"
                : "Date and time"}
              <input
                required
                aria-label={followUpType === "CALL" && callOutcome ? "Reschedule date and time" : "Date and time"}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                type="datetime-local"
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
              />
            </label>
            {followUpType === "CALL" && callOutcome === "OTHER" && (
              <input
                required
                className="rounded-lg border border-slate-300 px-3 py-2 sm:col-span-2"
                placeholder="Describe the result"
                value={outcomeReason}
                onChange={(event) => setOutcomeReason(event.target.value)}
              />
            )}
            {(followUpType !== "CALL" || callOutcome === "CALL_PICKUP") && (
              <textarea
                className="rounded-lg border border-slate-300 px-3 py-2 sm:col-span-2"
                rows={3}
                placeholder={
                  followUpType === "CALL"
                    ? "Call notes (optional)"
                    : "Follow-up details"
                }
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            )}
            <button
              disabled={
                saving ||
                !scheduledAt ||
                (followUpType === "CALL" &&
                  callOutcome === "OTHER" &&
                  !outcomeReason.trim())
              }
              className="rounded-lg bg-teal-700 px-4 py-2 text-white disabled:opacity-50 sm:col-span-2"
              onClick={() => void addFollowUp()}
            >
              {saving
                ? "Saving…"
                : followUpType === "CALL"
                  ? "Add call"
                  : "Schedule follow-up"}
            </button>
          </div>
        )}
      </section>

      {profile?.workspaceType === "INTERNAL" && registrationAccess.canView && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          {registrationAccess.registered ? (
            <>
              <h2 className="mb-2 font-semibold">Registered</h2>
              <p className="text-sm text-slate-600">
                Registration ID:{" "}
                {lead.studentProfiles?.[0]?.registrationId ?? "—"}
              </p>
            </>
          ) : (
            <>
              <h2 className="mb-2 font-semibold">Register student</h2>
              <p className="mb-4 text-sm text-slate-600">
                Create a student account linked to this lead. A password can
                then be entered or generated in the registration screen.
              </p>
              {registrationAccess.canRegister && (
                <button
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-white"
                  onClick={() =>
                    router.push(`/dashboard/leads/register/${lead.id}`)
                  }
                >
                  Register student
                </button>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="font-medium">{value || "—"}</p>
    </div>
  );
}

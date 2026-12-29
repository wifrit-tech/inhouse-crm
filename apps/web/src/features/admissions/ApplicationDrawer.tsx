"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Plane, RefreshCw, Upload } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Drawer } from "@/components/ui/Drawer";
import { Tabs } from "@/components/ui/Tabs";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { admissionsApi } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { openBlob, unwrapData, unwrapList } from "@/lib/api-client";
import { formatDateTime, statusCodeOf } from "@/lib/cn";
import { BatchPanel } from "./BatchPanel";
import { OfficerNames } from "./OfficerNames";

function toLocalInput(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
import type { AdmissionApplication, CollegeRecord, StudentDocument } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const APP_STATUSES = [
  "CREATED",
  "DOCUMENTS_PENDING",
  "READY_FOR_SUBMISSION",
  "APPLIED",
  "UNDER_COLLEGE_REVIEW",
  "ADMISSION_LETTER_RECEIVED",
  "REJECTED",
  "ON_HOLD",
];

const EXAM_STATUSES = [
  "PENDING",
  "SCHEDULED",
  "COMPLETED",
  "PASSED",
  "FAILED",
  "RESCHEDULED",
  "NOT_REQUIRED",
];

const TRAVEL_STATUSES = [
  "PENDING",
  "APPLIED",
  "UNDER_PROCESSING",
  "RECEIVED",
  "REJECTED",
  "ON_HOLD",
];

const TICKET_STATUSES = [
  "PENDING",
  "BOOKING_IN_PROGRESS",
  "BOOKED",
  "CANCELLED",
  "RESCHEDULED",
];

const docTypeCode = (doc: StudentDocument) =>
  typeof doc.docType === "string" ? doc.docType : doc.docType?.code || doc.docType?.id || "";

/** Newest version of each document type, each with its earlier versions. */
function groupDocumentVersions(documents: StudentDocument[]) {
  const groups = new Map<string, StudentDocument[]>();
  for (const doc of documents) {
    const type = docTypeCode(doc);
    const key = type ? `${type}:${doc.kind || ""}` : doc.id;
    groups.set(key, [...(groups.get(key) || []), doc]);
  }
  return [...groups.values()].map((versions) => {
    const [latest, ...older] = [...versions].sort((a, b) => (b.version || 0) - (a.version || 0));
    return { latest, older };
  });
}

/** Drawer on the staff screens; an inline page section in the Admission portal. */
export function ApplicationDrawer({
  applicationId,
  onClose,
  onChanged,
  admissionPortalMode = false,
  sharedDocuments,
}: {
  applicationId: string | null;
  onClose: () => void;
  onChanged: () => void;
  admissionPortalMode?: boolean;
  sharedDocuments?: StudentDocument[];
}) {
  const toast = useToast();
  const { session } = useAuth();
  const isAdmin = session?.user?.role === "CRM_ORGANIZATION_ADMIN";
  const [tab, setTab] = useState("documents");
  const [app, setApp] = useState<AdmissionApplication | null>(null);
  const [assignees, setAssignees] = useState<Array<{ id: string; name: string }>>([]);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [colleges, setColleges] = useState<CollegeRecord[]>([]);

  const [status, setStatus] = useState("CREATED");
  const [statusRemarks, setStatusRemarks] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceCollegeId, setReplaceCollegeId] = useState("");

  // Doc review state
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});

  // Exam state
  const [examStatus, setExamStatus] = useState("PENDING");
  const [examTypeId, setExamTypeId] = useState("");
  const [examModeId, setExamModeId] = useState("");
  const [examAt, setExamAt] = useState("");
  const [examResult, setExamResult] = useState("");
  const [examRemarks, setExamRemarks] = useState("");
  const [reviewingId, setReviewingId] = useState("");

  // Visa & Invitation state
  const [visaStatus, setVisaStatus] = useState("PENDING");
  const [invStatus, setInvStatus] = useState("PENDING");
  const [entryDate, setEntryDate] = useState("");
  const [visaDays, setVisaDays] = useState("");

  // Flight ticket state
  const [airline, setAirline] = useState("");
  const [flightNumber, setFlightNumber] = useState("");
  const [fromAirport, setFromAirport] = useState("");
  const [toAirport, setToAirport] = useState("");
  const [departureAt, setDepartureAt] = useState("");
  const [ticketRef, setTicketRef] = useState("");
  const [ticketStatus, setTicketStatus] = useState("PENDING");

  const [busy, setBusy] = useState(false);

  const load = useCallback(async (run: LiveRun) => {
    if (!applicationId) return;
    const background = run.kind === "background";
    try {
      const [aRes, asgRes, hRes, cRes] = await Promise.all([
        admissionsApi.application(applicationId),
        // Assignment and replacement are not part of the Admission portal.
        admissionPortalMode || background ? null : admissionsApi.assignees(applicationId).catch(() => null),
        admissionPortalMode ? null : admissionsApi.assignmentHistory(applicationId).catch(() => null),
        admissionPortalMode || background ? null : admissionsApi.colleges().catch(() => null),
      ]);
      if (!run.isCurrent()) return;
      const data = unwrapData<AdmissionApplication>(aRes);
      setApp(data);
      if (hRes) setHistory(unwrapList<Record<string, unknown>>(hRes).items);
      // Someone may be typing in the fields below, so a background refresh leaves them alone.
      if (background) return;
      setStatus(statusCodeOf(data.status) || "CREATED");
      setExamStatus(statusCodeOf(data.examStatus) || "PENDING");
      setExamResult(data.examResult || data.result || "");
      setExamRemarks(data.remarks || "");
      setExamAt(toLocalInput(data.examAt));
      setExamTypeId(data.examType?.id || "");
      setExamModeId(data.examMode?.id || "");
      setVisaStatus(statusCodeOf(data.visaStatus) || "PENDING");
      setInvStatus(statusCodeOf(data.invitationStatus) || "PENDING");
      setEntryDate(data.invitationEntryDate?.slice(0, 10) || "");
      setVisaDays(String(data.visaValidityDays ?? ""));
      // Backend student flight fields are flat (airline, ..., ticketStatus{code,label}).
      const st = data.student;
      setAirline(st?.airline || st?.flightTicket?.airline || "");
      setFlightNumber(st?.flightNumber || st?.flightTicket?.flightNumber || "");
      setFromAirport(st?.fromAirport || st?.flightTicket?.fromAirport || "");
      setToAirport(st?.toAirport || st?.flightTicket?.toAirport || "");
      setDepartureAt(toLocalInput(st?.departureAt || st?.flightTicket?.departureAt));
      setTicketRef(st?.ticketRef || st?.flightTicket?.ticketRef || st?.flightTicket?.reference || "");
      setTicketStatus(statusCodeOf(st?.ticketStatus || st?.flightTicket?.status) || "PENDING");
      if (asgRes) setAssignees(unwrapList<{ id: string; name: string }>(asgRes).items);
      if (cRes) setColleges(unwrapList<CollegeRecord>(cRes).items);
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Failed to load application", err instanceof Error ? err.message : "Error");
    }
  }, [applicationId, admissionPortalMode, toast]);

  useEffect(() => {
    if (applicationId) setTab("documents");
  }, [applicationId]);
  const reload = useLiveData(load, Boolean(applicationId));

  const updateStatus = async () => {
    if (!app) return;
    if (admissionPortalMode && status === "APPLIED") {
      if (statusCodeOf(app.status) === "APPLIED") {
        toast.error("This college application has already been applied");
        return;
      }
      if (statusCodeOf(app.status) !== "READY_FOR_SUBMISSION") {
        toast.error("This college application is not ready to apply yet");
        return;
      }
      if (!window.confirm(`Apply to ${app.college?.name || "this college"}?`)) return;
    }
    if (status === "REJECTED" && !statusRemarks.trim()) {
      toast.error("Remarks are required when rejecting an application");
      return;
    }
    setBusy(true);
    try {
      await admissionsApi.updateStatus(app.id, {
        status,
        ...(statusRemarks.trim() ? { remarks: statusRemarks.trim() } : {}),
      });
      toast.success("Application status updated");
      setStatusRemarks("");
      void reload();
      onChanged();
    } catch (err) {
      toast.error("Status update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const reviewDoc = async (doc: StudentDocument, decision: string) => {
    if (!app) return;
    const reason = (reviewReasons[doc.id] || "").trim();
    if ((decision === "REJECTED" || decision === "RE_UPLOAD_REQUIRED") && !reason) {
      toast.error("Reason is required", "Please provide a reason before rejecting or requesting re-upload.");
      return;
    }
    setReviewingId(doc.id);
    try {
      await admissionsApi.reviewDocument(app.id, doc.id, {
        status: decision,
        ...(reason ? { reason } : {}),
      });
      toast.success("Document decision saved");
      void reload();
      onChanged();
    } catch (err) {
      toast.error("Review failed", err instanceof Error ? err.message : "Error");
    } finally {
      setReviewingId("");
    }
  };

  const applyToCollege = async () => {
    if (!app || statusCodeOf(app.status) !== "READY_FOR_SUBMISSION") return;
    if (!window.confirm(`Apply to ${app.college?.name || "this college"}?`)) return;
    setBusy(true);
    try {
      await admissionsApi.updateStatus(app.id, { status: "APPLIED" });
      toast.success("Application submitted to college");
      setStatus("APPLIED");
      await reload();
      onChanged();
    } catch (err) {
      toast.error("Application could not be submitted", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const saveExam = async () => {
    if (!app) return;
    setBusy(true);
    try {
      await admissionsApi.updateExam(app.id, {
        examStatus,
        examTypeId: examTypeId || null,
        examModeId: examModeId || null,
        examAt: examAt ? new Date(examAt).toISOString() : null,
        result: examResult.trim() || null,
        ...(examRemarks.trim() ? { remarks: examRemarks.trim() } : {}),
      });
      toast.success("Exam / interview details saved");
      void reload();
      onChanged();
    } catch (err) {
      toast.error("Exam update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const saveFlight = async () => {
    if (!app?.student?.id) return;
    if (!airline.trim() || !flightNumber.trim() || !fromAirport.trim() || !toAirport.trim() || !ticketRef.trim() || !departureAt) {
      toast.error("All flight ticket fields are required");
      return;
    }
    setBusy(true);
    try {
      await admissionsApi.updateFlightTicket(app.student.id, {
        airline,
        flightNumber,
        fromAirport,
        toAirport,
        departureAt: new Date(departureAt).toISOString(),
        ticketRef,
        status: ticketStatus,
      });
      toast.success("Flight ticket updated");
      void reload();
      onChanged();
    } catch (err) {
      toast.error("Ticket update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const handleAssign = async () => {
    if (!app || !assigneeId) return;
    try {
      await admissionsApi.assign(app.id, assigneeId);
      toast.success("Application assigned");
      void reload();
      onChanged();
    } catch (err) {
      toast.error("Assign failed", err instanceof Error ? err.message : "Error");
    }
  };

  const handleUnassign = async () => {
    if (!app) return;
    try {
      await admissionsApi.unassign(app.id);
      toast.success("Application unassigned");
      void reload();
      onChanged();
    } catch (err) {
      toast.error("Unassign failed", err instanceof Error ? err.message : "Error");
    }
  };

  const handleReplace = async () => {
    if (!app || !replaceCollegeId) return;
    try {
      await admissionsApi.withdrawAndReplace(app.id, replaceCollegeId);
      toast.success("Application withdrawn and replaced");
      setReplaceOpen(false);
      onChanged();
      onClose();
    } catch (err) {
      toast.error("Replacement failed", err instanceof Error ? err.message : "Error");
    }
  };

  const studentName =
    app?.student?.fullName ||
    app?.student?.name ||
    [app?.student?.firstName, app?.student?.lastName].filter(Boolean).join(" ") ||
    "Application";

  const docGroups = useMemo(() => {
    const documents = app?.student?.documents || [];
    if (!admissionPortalMode) return documents.map((latest) => ({ latest, older: [] as StudentDocument[] }));
    // Uploader and reviewer details come with the student summary; live status wins.
    const sharedById = new Map((sharedDocuments || []).map((document) => [document.id, document]));
    return groupDocumentVersions(documents.map((document) => ({ ...sharedById.get(document.id), ...document })));
  }, [admissionPortalMode, app, sharedDocuments]);

  const previewFile = async (url: string) => {
    try {
      await openBlob(url);
    } catch (err) {
      toast.error("Preview failed", err instanceof Error ? err.message : "Error");
    }
  };

  const invitationPanel = app && (
    <div className="space-y-3 rounded-xl border border-borderline p-4">
      <h3 className="text-sm font-semibold text-ink">Invitation Letter</h3>
      <Select
        label="Status"
        value={invStatus}
        onChange={(e) => setInvStatus(e.target.value)}
        options={TRAVEL_STATUSES.map((s) => ({ value: s, label: s.replaceAll("_", " ") }))}
      />
      <DateInput label="Entry Date" hint="The day the student may enter the country." value={entryDate} onChange={setEntryDate} />
      <Button
        size="sm"
        onClick={async () => {
          try {
            await admissionsApi.updateInvitation(app.id, invStatus, { entryDate: entryDate || null });
            toast.success("Invitation status updated");
            void reload();
            onChanged();
          } catch (err) {
            toast.error("Failed", err instanceof Error ? err.message : "Error");
          }
        }}
      >
        Save Status
      </Button>
      <div className="pt-2">
        <label className="text-xs font-medium text-ink-secondary">Upload File (max 200 KB)</label>
        <input
          type="file"
          className="mt-1 block text-xs"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              await admissionsApi.uploadInvitationFile(app.id, f);
              toast.success("Invitation file uploaded");
              void reload();
              onChanged();
            } catch (err) {
              toast.error("Upload failed", err instanceof Error ? err.message : "Error");
            }
          }}
        />
        {app.invitationFileUrl && (
          <a
            href={app.invitationFileUrl}
            onClick={async (e) => {
              e.preventDefault();
              try { await openBlob(app.invitationFileUrl as string); } catch (err) { toast.error("Preview failed", err instanceof Error ? err.message : "Error"); }
            }}
            className="mt-2 inline-block text-xs font-medium text-brand hover:underline"
          >
            Preview Invitation File
          </a>
        )}
      </div>
    </div>
  );

  const visaPanel = app && (
    <div className="space-y-3 rounded-xl border border-borderline p-4">
      <h3 className="text-sm font-semibold text-ink">Visa Processing</h3>
      <Select
        label="Status"
        value={visaStatus}
        onChange={(e) => setVisaStatus(e.target.value)}
        options={TRAVEL_STATUSES.map((s) => ({ value: s, label: s.replaceAll("_", " ") }))}
      />
      <Input label="Validity (days)" type="number" min={1} max={3650} step={1} value={visaDays} onChange={(e) => setVisaDays(e.target.value)} />
      <Button
        size="sm"
        onClick={async () => {
          try {
            await admissionsApi.updateVisa(app.id, visaStatus, { validityDays: visaDays ? Number(visaDays) : null });
            toast.success("Visa status updated");
            void reload();
            onChanged();
          } catch (err) {
            toast.error("Failed", err instanceof Error ? err.message : "Error");
          }
        }}
      >
        Save Status
      </Button>
      <div className="pt-2">
        <label className="text-xs font-medium text-ink-secondary">Upload File (max 200 KB)</label>
        <input
          type="file"
          className="mt-1 block text-xs"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              await admissionsApi.uploadVisaFile(app.id, f);
              toast.success("Visa file uploaded");
              void reload();
              onChanged();
            } catch (err) {
              toast.error("Upload failed", err instanceof Error ? err.message : "Error");
            }
          }}
        />
        {app.visaFileUrl && (
          <a
            href={app.visaFileUrl}
            onClick={async (e) => {
              e.preventDefault();
              try { await openBlob(app.visaFileUrl as string); } catch (err) { toast.error("Preview failed", err instanceof Error ? err.message : "Error"); }
            }}
            className="mt-2 inline-block text-xs font-medium text-brand hover:underline"
          >
            Preview Visa File
          </a>
        )}
      </div>
    </div>
  );

  const content = app && (
          <div className="space-y-5">
            {admissionPortalMode && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-ink">{app.college?.name || "College"}</h2>
                <StatusBadge status={app.status || "CREATED"} />
              </div>
            )}
            <dl className="grid gap-x-6 gap-y-3 rounded-xl border border-borderline p-4 sm:grid-cols-2">
              {!admissionPortalMode && [
                ["Phone", app.student?.phone, app.student?.phone && `tel:${app.student.phone}`],
                ["Email", app.student?.email, app.student?.email && `mailto:${app.student.email}`],
                ["Registration ID", app.student?.registrationId, ""],
              ].map(([label, value, href]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-ink-muted">{label}</dt>
                  <dd className="mt-1 break-words text-sm text-ink">{href ? <a href={href} className="hover:text-brand hover:underline">{value}</a> : value || "Not provided"}</dd>
                </div>
              ))}
              <div className="min-w-0">
                <dt className="text-xs text-ink-muted">Officer</dt>
                <dd className="mt-1 text-sm text-ink"><OfficerNames application={app} /></dd>
              </div>
            </dl>
            {/* Quick Status Bar */}
            <div className="flex flex-col gap-3 rounded-xl border border-borderline bg-slate-50/70 p-4 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Select
                  label="Application Status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  options={APP_STATUSES.map((s) => ({ value: s, label: s.replaceAll("_", " ") }))}
                />
              </div>
              <div className="flex-1">
                <Input
                  label="Remarks (required if Rejected)"
                  placeholder="Optional status remark…"
                  value={statusRemarks}
                  onChange={(e) => setStatusRemarks(e.target.value)}
                />
              </div>
              <Button loading={busy} onClick={updateStatus}>
                Update
              </Button>
              {admissionPortalMode && statusCodeOf(app.status) === "READY_FOR_SUBMISSION" && (
                <Button loading={busy} onClick={applyToCollege}>Apply</Button>
              )}
              {isAdmin && (
                <Button variant="danger" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setReplaceOpen(true)}>
                  Replace
                </Button>
              )}
            </div>

            <Tabs
              variant="underline"
              active={tab}
              onChange={setTab}
              items={admissionPortalMode ? [
                { id: "documents", label: "Documents", count: docGroups.length },
                { id: "exam", label: "Exam / Interview" },
                { id: "letter", label: "Admission Letter" },
                { id: "invitation", label: "Invitation" },
                { id: "visa", label: "Visa" },
                { id: "flight", label: "Flight Ticket" },
              ] : [
                { id: "documents", label: "Documents", count: docGroups.length },
                { id: "exam", label: "Exam / Interview" },
                { id: "travel", label: "Visa & Invitation" },
                { id: "letter", label: "Admission Letter" },
                ...(isAdmin ? [{ id: "batch", label: "Batch" }] : []),
                { id: "flight", label: "Flight Ticket" },
                { id: "history", label: "Assignment & History" },
              ]}
            />

            {tab === "documents" && (
              <div className="space-y-3">
                {docGroups.length === 0 ? (
                  <p className="py-8 text-center text-xs text-ink-muted">No documents uploaded yet.</p>
                ) : (
                  docGroups.map(({ latest: doc, older }) => {
                    const st = typeof doc.status === "string" ? doc.status : doc.status?.code || doc.status?.label;
                    const typeName = typeof doc.docType === "string" ? doc.docType : doc.docType?.label || doc.docType?.name;
                    return (
                      <div key={doc.id} className="rounded-xl border border-borderline p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <FileText className="h-4 w-4 text-brand" />
                            <div>
                              <p className="text-sm font-medium text-ink">{typeName || doc.fileName || "Document"}</p>
                              <p className="text-xs text-ink-muted">{doc.fileName || ""}</p>
                              {admissionPortalMode && doc.reviewedBy && doc.reviewedAt ? (
                                <p className="mt-0.5 text-[11px] text-ink-muted">Last reviewed by {doc.reviewedBy.name} · {formatDateTime(doc.reviewedAt)}</p>
                              ) : admissionPortalMode && doc.uploadedBy && doc.createdAt ? (
                                <p className="mt-0.5 text-[11px] text-ink-muted">Uploaded by {doc.uploadedBy.name} · {formatDateTime(doc.createdAt)}</p>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={st} />
                            <a
                              href={doc.fileUrl || `/api/organization/admissions/applications/${app.id}/documents/${doc.id}/file`}
                              onClick={async (e) => {
                                e.preventDefault();
                                try {
                                  await openBlob(doc.fileUrl || `/api/organization/admissions/applications/${app.id}/documents/${doc.id}/file`);
                                } catch (err) {
                                  toast.error("Preview failed", err instanceof Error ? err.message : "Error");
                                }
                              }}
                              className="text-xs font-medium text-brand hover:underline"
                            >
                              Preview
                            </a>
                          </div>
                        </div>
                        <Textarea
                          placeholder="Reason / remarks (required for Reject or Re-upload)…"
                          className="min-h-[56px]"
                          value={reviewReasons[doc.id] || ""}
                          onChange={(e) =>
                            setReviewReasons((prev) => ({ ...prev, [doc.id]: e.target.value }))
                          }
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="soft" loading={reviewingId === doc.id} onClick={() => reviewDoc(doc, "APPROVED")}>
                            Approve
                          </Button>
                          <Button size="sm" variant="secondary" disabled={reviewingId === doc.id} onClick={() => reviewDoc(doc, "RE_UPLOAD_REQUIRED")}>
                            Request Re-upload
                          </Button>
                          <Button size="sm" variant="danger" disabled={reviewingId === doc.id} onClick={() => reviewDoc(doc, "REJECTED")}>
                            Reject
                          </Button>
                        </div>
                        {older.length > 0 && (
                          <details className="border-t border-borderline pt-3 text-xs text-ink-secondary">
                            <summary className="cursor-pointer font-medium">Older versions ({older.length})</summary>
                            <ul className="mt-2 space-y-2">
                              {older.map((old) => (
                                <li key={old.id} className="flex flex-wrap items-center justify-between gap-2">
                                  <span>{old.fileName || "Document"}{old.createdAt ? ` · ${formatDateTime(old.createdAt)}` : ""}</span>
                                  <span className="flex items-center gap-2">
                                    <StatusBadge status={old.status} />
                                    <button type="button" className="font-medium text-brand hover:underline" onClick={() => void previewFile(old.fileUrl || `/api/organization/admissions/applications/${app.id}/documents/${old.id}/file`)}>Preview</button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {tab === "exam" && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Exam Status"
                    value={examStatus}
                    onChange={(e) => setExamStatus(e.target.value)}
                    options={EXAM_STATUSES.map((s) => ({ value: s, label: s.replaceAll("_", " ") }))}
                  />
                  <Select
                    label="Exam Type"
                    placeholder="Select type"
                    value={examTypeId}
                    onChange={(e) => setExamTypeId(e.target.value)}
                    options={(app.examTypes || []).map((t) => ({ value: t.id, label: t.label }))}
                  />
                  <Select
                    label="Exam Mode"
                    placeholder="Select mode"
                    value={examModeId}
                    onChange={(e) => setExamModeId(e.target.value)}
                    options={(app.examModes || []).map((t) => ({ value: t.id, label: t.label }))}
                  />
                  <Input
                    label="Date & Time"
                    type="datetime-local"
                    value={examAt}
                    onChange={(e) => setExamAt(e.target.value)}
                  />
                  <Input label="Result" value={examResult} onChange={(e) => setExamResult(e.target.value)} />
                  <Input label="Remarks" value={examRemarks} onChange={(e) => setExamRemarks(e.target.value)} />
                </div>
                <Button loading={busy} onClick={saveExam}>Save Exam Details</Button>
              </div>
            )}

            {tab === "travel" && (
              <div className="grid gap-4 sm:grid-cols-2">
                {invitationPanel}
                {visaPanel}
              </div>
            )}

            {tab === "invitation" && invitationPanel}

            {tab === "visa" && visaPanel}

            {tab === "letter" && (
              <div className="space-y-4 rounded-xl border border-borderline p-5 text-center">
                <Upload className="mx-auto h-8 w-8 text-brand" />
                <div>
                  <p className="text-sm font-semibold text-ink">Upload Admission Letter (PDF only, max 200 KB)</p>
                  <p className="mt-0.5 text-xs text-ink-muted">Authorized students can download this from their portal.</p>
                </div>
                <input
                  type="file"
                  accept="application/pdf"
                  className="mx-auto block text-xs"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      await admissionsApi.uploadLetter(app.id, f);
                      toast.success("Admission letter uploaded");
                      void reload();
                      onChanged();
                    } catch (err) {
                      toast.error("Upload failed", err instanceof Error ? err.message : "Error");
                    }
                  }}
                />
                {app.letterUrl && (
                  <a
                    href={app.letterUrl}
                    onClick={async (e) => {
                      e.preventDefault();
                      try { await openBlob(app.letterUrl as string); } catch (err) { toast.error("Preview failed", err instanceof Error ? err.message : "Error"); }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                  >
                    Preview Current Admission Letter
                  </a>
                )}
                {admissionPortalMode && app.staffLetters && app.staffLetters.length > 0 && (
                  <div className="space-y-2 border-t border-borderline pt-4 text-left text-xs text-ink-secondary">
                    <p className="font-semibold text-ink">Uploaded by other staff</p>
                    {app.staffLetters.map((letter) => (
                      <div key={letter.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>{letter.fileName || "Admission letter"}{letter.uploadedBy?.name ? ` · ${letter.uploadedBy.name}` : ""}{letter.createdAt ? ` · ${formatDateTime(letter.createdAt)}` : ""}</span>
                        <button type="button" className="font-medium text-brand hover:underline" onClick={() => void previewFile(letter.fileUrl)}>Preview</button>
                      </div>
                    ))}
                  </div>
                )}
                {admissionPortalMode && app.hasUnplacedLetter && (
                  <p className="border-t border-borderline pt-4 text-left text-xs text-ink-secondary">
                    Other staff uploaded a letter for this student without recording its college, so it is not shown here. Ask them for the file and upload it above if it belongs to this college.
                  </p>
                )}
              </div>
            )}

            {tab === "batch" && isAdmin && app.student?.id && (
              <BatchPanel
                studentId={app.student.id}
                collegeId={app.college?.id || ""}
                batch={app.student.batch}
                onChanged={() => {
                  void reload();
                  onChanged();
                }}
              />
            )}

            {tab === "flight" && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="Airline" value={airline} onChange={(e) => setAirline(e.target.value)} />
                  <Input label="Flight Number" value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} />
                  <Input label="From Airport" value={fromAirport} onChange={(e) => setFromAirport(e.target.value)} />
                  <Input label="To Airport" value={toAirport} onChange={(e) => setToAirport(e.target.value)} />
                  <Input label="Departure Date & Time" type="datetime-local" value={departureAt} onChange={(e) => setDepartureAt(e.target.value)} />
                  <Input label="Ticket Reference / PNR" value={ticketRef} onChange={(e) => setTicketRef(e.target.value)} />
                  <Select
                    label="Ticket Status"
                    value={ticketStatus}
                    onChange={(e) => setTicketStatus(e.target.value)}
                    options={TICKET_STATUSES.map((s) => ({ value: s, label: s.replaceAll("_", " ") }))}
                  />
                </div>
                <Button loading={busy} icon={<Plane className="h-4 w-4" />} onClick={saveFlight}>
                  Save Flight Ticket
                </Button>
                {app.student?.id && (
                  <div className="border-t border-borderline pt-3">
                    <label className="text-xs font-medium text-ink-secondary">Upload Ticket File (max 200 KB)</label>
                    <input
                      type="file"
                      className="mt-1 block text-xs"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f || !app.student?.id) return;
                        try {
                          await admissionsApi.uploadFlightTicketFile(app.student.id, f);
                          toast.success("Flight ticket uploaded");
                          void reload();
                          onChanged();
                        } catch (err) {
                          toast.error("Upload failed", err instanceof Error ? err.message : "Error");
                        }
                      }}
                    />
                    {app.student?.flightTicketUrl && (
                      <a
                        href={app.student.flightTicketUrl}
                        onClick={async (e) => {
                          e.preventDefault();
                          try { await openBlob(app.student?.flightTicketUrl as string); } catch (err) { toast.error("Preview failed", err instanceof Error ? err.message : "Error"); }
                        }}
                        className="mt-2 inline-block text-xs font-medium text-brand hover:underline"
                      >
                        Preview Ticket File
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === "history" && (
              <div className="space-y-4">
                {isAdmin ? (
                  <div className="flex flex-wrap items-end gap-2 rounded-xl border border-borderline bg-slate-50/70 p-4">
                    <div className="flex-1 min-w-[200px]">
                      <Select
                        label="Assign Officer"
                        placeholder="Select employee…"
                        value={assigneeId}
                        onChange={(e) => setAssigneeId(e.target.value)}
                        options={assignees.map((a) => ({ value: a.id, label: a.name }))}
                      />
                    </div>
                    <Button size="sm" onClick={handleAssign}>Assign</Button>
                    <Button size="sm" variant="danger" onClick={handleUnassign}>Unassign</Button>
                  </div>
                ) : (
                  <p className="rounded-xl border border-borderline bg-slate-50/70 p-4 text-xs text-ink-secondary">
                    Assigned officer: <span className="font-medium text-ink"><OfficerNames application={app} /></span>
                  </p>
                )}
                <div className="divide-y divide-borderline rounded-xl border border-borderline">
                  {history.length === 0 ? (
                    <p className="p-6 text-center text-xs text-ink-muted">No assignment history yet.</p>
                  ) : (
                    history.map((h, i) => {
                      const prev = (h.previousAssignee as { name?: string } | undefined)?.name;
                      const next = (h.newAssignee as { name?: string } | undefined)?.name;
                      const by = (h.changedBy as { name?: string } | undefined)?.name;
                      return (
                        <div key={String(h.id || i)} className="p-3 text-xs">
                          <p className="font-medium text-ink">
                            {prev || next
                              ? `${prev || "Unassigned"} → ${next || "Unassigned"}${by ? ` by ${by}` : ""}`
                              : String(h.action || h.event || "Assignment changed")}
                          </p>
                          <p className="text-ink-muted">{formatDateTime(String(h.createdAt || ""))}</p>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
  );

  if (admissionPortalMode)
    return <Card className="p-5">{content || <p className="text-sm text-ink-muted">Loading application…</p>}</Card>;

  return (
    <>
      <Drawer
        open={Boolean(applicationId)}
        onClose={onClose}
        title={studentName}
        subtitle={app?.college?.name || ""}
        headerExtra={app && <StatusBadge status={app.status || "CREATED"} />}
        width="xl"
      >
        {content}
      </Drawer>

      <Modal
        open={replaceOpen}
        onClose={() => setReplaceOpen(false)}
        title="Withdraw & Replace College"
        subtitle="Withdraws this application and creates a new one for the selected college."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReplaceOpen(false)}>Cancel</Button>
            <Button variant="danger" onClick={handleReplace}>Confirm Replacement</Button>
          </>
        }
      >
        <Select
          label="New Target College"
          placeholder="Select college…"
          value={replaceCollegeId}
          onChange={(e) => setReplaceCollegeId(e.target.value)}
          options={colleges.map((c) => ({ value: c.id, label: c.name }))}
        />
      </Modal>
    </>
  );
}

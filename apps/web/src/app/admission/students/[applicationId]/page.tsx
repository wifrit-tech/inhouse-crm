"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../../../../lib/api";
import { isForbiddenWorkspaceError, workspaceApi } from "../../../../lib/crm-workspace";
import { StudentDocumentPreview } from "../../../../components/student-document-preview";

type Detail = {
  id: string;
  preference: number;
  assignedToId: string | null;
  assignedTo: { id: string; name: string; email: string } | null;
  status: { code: string; label: string } | null;
  letterUrl: string | null;
  invitationStatus: { code: string; label: string } | null;
  invitationFileUrl: string | null;
  visaStatus: { code: string; label: string } | null;
  visaFileUrl: string | null;
  examUpdatedBy: { id: string; name: string } | null;
  student: {
    id: string;
    fullName: string;
    registrationId: string;
    email: string | null;
    phone: string;
    airline: string | null;
    flightNumber: string | null;
    fromAirport: string | null;
    toAirport: string | null;
    departureAt: string | null;
    ticketRef: string | null;
    ticketStatus: { code: string; label: string } | null;
    flightTicketUrl: string | null;
    address: string | null;
    gender: string | null;
    dob: string | null;
    fatherName: string | null;
    motherName: string | null;
    branch: { branchName: string };
    state: { name: string };
    documents: Array<{
      id: string;
      fileName: string;
      version: number;
      status: { label: string } | null;
      rejectReason: string | null;
      docType: { label: string } | null;
      fileUrl: string;
    }>;
  };
  college: { id: string; name: string; city: string; country: string };
  examAt: string | null;
  examResult: string | null;
  examType: { id: string; label: string } | null;
  examMode: { id: string; label: string } | null;
  examTypes: Array<{ id: string; label: string }>;
  examModes: Array<{ id: string; label: string }>;
  examStatus: { id: string; code: string; label: string } | null;
  histories: Array<{
    id: string;
    eventType: string;
    previousValue: string | null;
    newValue: string | null;
    studentMessage: string | null;
    internalRemarks: string | null;
    createdAt: string;
  }>;
};
const statuses = [
  "CREATED",
  "DOCUMENTS_PENDING",
  "READY_FOR_SUBMISSION",
  "APPLIED",
  "UNDER_COLLEGE_REVIEW",
  "ADMISSION_LETTER_RECEIVED",
  "REJECTED",
  "ON_HOLD",
  "WITHDRAWN",
];
const statusLabels: Record<string, string> = {
  CREATED: "Created",
  DOCUMENTS_PENDING: "Documents Pending",
  READY_FOR_SUBMISSION: "Ready for Submission",
  APPLIED: "Applied",
  UNDER_COLLEGE_REVIEW: "Under College Review",
  ADMISSION_LETTER_RECEIVED: "Admission Letter Received",
  REJECTED: "Rejected",
  ON_HOLD: "On Hold",
  WITHDRAWN: "Withdrawn",
};
export default function AdmissionApplicationDetailPage() {
  const params = useParams<{ applicationId: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [status, setStatus] = useState("CREATED");
  const [canWithdraw, setCanWithdraw] = useState(false);
  const [canAssign, setCanAssign] = useState(false);
  const [colleges, setColleges] = useState<Array<{ id: string; name: string }>>([]);
  const [replacementCollegeId, setReplacementCollegeId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    fileName: string;
    fileUrl: string;
  } | null>(null);
  const load = async () => {
    const r = await workspaceApi.admissionApplication(params.applicationId);
    const d = r.data as Detail;
    setDetail(d);
    setStatus(d.status?.code ?? "CREATED");
  };
  useEffect(() => {
    let active = true;
    void Promise.all([
      workspaceApi.admissionApplication(params.applicationId),
      workspaceApi.admissionProfile(),
      workspaceApi.admissionColleges(),
    ])
      .then(([r, profile, collegeResult]) => {
        if (active) {
          const d = r.data as Detail;
          setDetail(d);
          setStatus(d.status?.code ?? "CREATED");
          setCanWithdraw(Boolean(profile.data?.canWithdraw));
          setCanAssign(Boolean(profile.data?.canAssign));
          setColleges(collegeResult.data ?? []);
        }
      })
      .catch((e) => {
        if (active && !isForbiddenWorkspaceError(e))
          setError(
            e instanceof Error ? e.message : "Could not load application.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params.applicationId]);
  const saveStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (status === "WITHDRAWN") {
        if (!canWithdraw) throw new Error("Only an Organization Admin can withdraw and replace an application.");
        if (!replacementCollegeId) throw new Error("Choose a replacement college.");
        await workspaceApi.withdrawAndReplaceAdmissionApplication(params.applicationId, replacementCollegeId);
        router.replace("/admission/students");
        return;
      }
      if (status === "REJECTED" && !remarks.trim()) throw new Error("Enter a reason when rejecting an application.");
      await workspaceApi.updateAdmissionStatus(params.applicationId, {
        status,
        remarks,
      });
      setNotice("Application status saved.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save status.");
    } finally {
      setBusy(false);
    }
  };
  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await workspaceApi.uploadAdmissionApplicationLetter(
        params.applicationId,
        file,
      );
      setNotice("Admission letter uploaded.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload letter.");
    } finally {
      setBusy(false);
    }
  };
  if (loading)
    return (
      <p role="status" className="p-8">
        Loading application…
      </p>
    );
  if (error && !detail)
    return (
      <p role="alert" className="rounded-xl bg-rose-50 p-5 text-rose-800">
        {error}
      </p>
    );
  if (!detail) return null;
  return (
    <div className="mx-auto max-w-6xl">
      <button
        onClick={() => router.back()}
        className="text-sm font-semibold text-teal-800"
      >
        ← Back to students
      </button>
      {canAssign && <AssignmentEditor applicationId={detail.id} assignedTo={detail.assignedTo} onSaved={load} />}
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-teal-800">
            {detail.college.name} ·{" "}
            {detail.preference === 1 ? "First" : "Second"} preference
          </p>
          <h1 className="mt-1 text-3xl font-bold">{detail.student.fullName}</h1>
          <p className="mt-2 text-slate-500">
            {detail.student.registrationId} · {detail.student.phone}
          </p>
        </div>
        <span className="rounded-full bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800">
          {detail.status?.label ?? "Created"}
        </span>
      </div>
      {error && (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-5 rounded-xl bg-emerald-50 p-4 text-emerald-800"
        >
          {notice}
        </p>
      )}
      <div className="mt-6 grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
        <section className="space-y-5">
          <article className="rounded-2xl border bg-white p-5">
            <h2 className="font-semibold">Personal details</h2>
            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              {[
                ["Email", detail.student.email],
                ["Date of birth", detail.student.dob?.slice(0, 10)],
                ["Gender", detail.student.gender],
                ["Address", detail.student.address],
                ["Father", detail.student.fatherName],
                ["Mother", detail.student.motherName],
                ["Branch", detail.student.branch.branchName],
                ["State", detail.student.state.name],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-slate-500">{k}</dt>
                  <dd className="mt-1">{v || "—"}</dd>
                </div>
              ))}
            </dl>
          </article>
          <article className="rounded-2xl border bg-white p-5">
            <h2 className="font-semibold">Documents</h2>
            {detail.student.documents.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No documents uploaded.
              </p>
            ) : (
              <ul className="mt-3 divide-y">
                {detail.student.documents.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <span>
                      {doc.docType?.label ?? doc.fileName} ·{" "}
                      {doc.status?.label ?? "Pending"} · v{doc.version}
                      {doc.rejectReason && <span className="block text-rose-700">Reason: {doc.rejectReason}</span>}
                    </span>
                    <button
                      onClick={() =>
                        setPreview({
                          fileName: doc.fileName,
                          fileUrl: `${api}${doc.fileUrl}`,
                        })
                      }
                      className="font-semibold text-teal-800"
                    >
                      View
                    </button>
                    <DocumentReviewActions applicationId={detail.id} documentId={doc.id} onSaved={load} />
                  </li>
                ))}
              </ul>
            )}
            {preview && (
              <StudentDocumentPreview
                {...preview}
                onClose={() => setPreview(null)}
              />
            )}
          </article>
          <article className="rounded-2xl border bg-white p-5">
            <h2 className="font-semibold">Application history</h2>
            {detail.histories.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No changes recorded.
              </p>
            ) : (
              <ol className="mt-4 space-y-4">
                {detail.histories.map((item) => (
                  <li key={item.id} className="border-l-2 border-teal-200 pl-4">
                    <p className="text-sm font-medium">
                      {item.eventType.replaceAll("_", " ")} ·{" "}
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                    {item.studentMessage && (
                      <p className="mt-1 text-sm text-slate-600">
                        Student update: {item.studentMessage}
                      </p>
                    )}
                    {item.internalRemarks && (
                      <p className="mt-1 text-sm text-amber-800">
                        Staff remarks: {item.internalRemarks}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </article>
        </section>
        <section className="space-y-5">
          <form
            onSubmit={saveStatus}
            className="rounded-2xl border bg-white p-5"
          >
            <h2 className="font-semibold">Update application status</h2>
            <label className="mt-4 block text-sm">
              Status
              <select
                className="mt-1 min-h-11 w-full rounded-lg border px-3"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {statuses.map((x) => (
                  <option key={x} value={x} disabled={x === "WITHDRAWN" && !canWithdraw}>
                    {x === "WITHDRAWN" && !canWithdraw ? "Withdrawn (Org Admin only)" : statusLabels[x] ?? x}
                  </option>
                ))}
              </select>
            </label>
            {status === "WITHDRAWN" && canWithdraw && (
              <label className="mt-4 block text-sm">
                Replacement college
                <select className="mt-1 min-h-11 w-full rounded-lg border px-3" value={replacementCollegeId} onChange={(e) => setReplacementCollegeId(e.target.value)} required>
                  <option value="">Select replacement college</option>
                  {colleges.filter((college) => college.id !== detail.college.id).map((college) => <option key={college.id} value={college.id}>{college.name}</option>)}
                </select>
              </label>
            )}
            <label className="mt-4 block text-sm">
              Internal remarks
              <textarea
                className="mt-1 min-h-24 w-full rounded-lg border p-3"
                maxLength={2000}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </label>
            <button
              disabled={busy}
              className="mt-4 rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {status === "WITHDRAWN" ? "Withdraw and replace" : "Save status"}
            </button>
          </form>
          <article className="rounded-2xl border bg-white p-5">
            <h2 className="font-semibold">Admission letter</h2>
            <p className="mt-1 text-sm text-slate-500">
              Upload a PDF. This letter appears in the student portal.
            </p>
            {detail.letterUrl && (
              <button
                onClick={() =>
                  setPreview({
                    fileName: "Admission letter",
                    fileUrl: `${api}${detail.letterUrl}`,
                  })
                }
                className="mt-3 block text-sm font-semibold text-teal-800"
              >
                View current letter
              </button>
            )}
            <label className="mt-4 inline-flex cursor-pointer rounded-lg border px-4 py-2.5 text-sm font-semibold">
              {busy ? "Uploading…" : "Upload / replace PDF"}
              <input
                className="sr-only"
                type="file"
                accept="application/pdf,.pdf"
                disabled={busy}
                onChange={(e) => void upload(e.target.files?.[0])}
              />
            </label>
          </article>
          <ExamEditor
            key={detail.id}
            applicationId={detail.id}
            examStatus={detail.examStatus?.code ?? "PENDING"}
            examTypeId={detail.examType?.id ?? ""}
            examModeId={detail.examMode?.id ?? ""}
            examAt={detail.examAt?.slice(0, 16) ?? ""}
            examResult={detail.examResult ?? ""}
            examTypes={detail.examTypes ?? []}
            examModes={detail.examModes ?? []}
            updatedBy={detail.examUpdatedBy?.name ?? null}
            onSaved={async () => {
              await load();
              setNotice("Exam details updated.");
            }}
          />
          <TravelDocumentEditor applicationId={detail.id} kind="invitation" status={detail.invitationStatus?.code ?? "PENDING"} fileUrl={detail.invitationFileUrl} onSaved={load} />
          <TravelDocumentEditor applicationId={detail.id} kind="visa" status={detail.visaStatus?.code ?? "PENDING"} fileUrl={detail.visaFileUrl} onSaved={load} />
          <FlightTicketEditor student={detail.student} onSaved={load} />
        </section>
      </div>
    </div>
  );
}

function ExamEditor({
  applicationId,
  examStatus,
  examTypeId,
  examModeId,
  examAt,
  examResult,
  examTypes,
  examModes,
  updatedBy,
  onSaved,
}: {
  applicationId: string;
  examStatus: string;
  examTypeId: string;
  examModeId: string;
  examAt: string;
  examResult: string;
  examTypes: Array<{ id: string; label: string }>;
  examModes: Array<{ id: string; label: string }>;
  updatedBy: string | null;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState({
    examStatus,
    examTypeId,
    examModeId,
    examAt,
    examResult,
    remarks: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await workspaceApi.updateAdmissionExam(applicationId, {
            examStatus: values.examStatus,
            examTypeId: values.examTypeId || null,
            examModeId: values.examModeId || null,
            examAt: values.examAt
              ? new Date(values.examAt).toISOString()
              : null,
            result: values.examResult || null,
            remarks: values.remarks || null,
          });
          await onSaved();
        } catch (e) {
          setError(
            e instanceof Error ? e.message : "Could not update exam details.",
          );
        } finally {
          setBusy(false);
        }
      }}
      className="rounded-2xl border bg-white p-5"
    >
      <h2 className="font-semibold">Exam / interview</h2>
      <p className="mt-1 text-xs text-slate-500">Last updated by: {updatedBy ?? "Not recorded"}</p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {error}
        </p>
      )}
      <label className="mt-4 block text-sm">
        Type
        <select
          className="mt-1 min-h-11 w-full rounded-lg border px-3"
          value={values.examTypeId}
          onChange={(e) =>
            setValues((v) => ({ ...v, examTypeId: e.target.value }))
          }
        >
          <option value="">Not set</option>
          {examTypes.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-4 block text-sm">
        Mode
        <select
          className="mt-4 min-h-11 w-full rounded-lg border px-3"
          value={values.examModeId}
          onChange={(e) =>
            setValues((v) => ({ ...v, examModeId: e.target.value }))
          }
        >
          <option value="">Not set</option>
          {examModes.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-4 block text-sm">
        Status
        <select
          className="mt-1 min-h-11 w-full rounded-lg border px-3"
          value={values.examStatus}
          onChange={(e) =>
            setValues((v) => ({ ...v, examStatus: e.target.value }))
          }
        >
          {[
            "PENDING",
            "SCHEDULED",
            "COMPLETED",
            "PASSED",
            "FAILED",
            "RESCHEDULED",
            "NOT_REQUIRED",
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label className="mt-4 block text-sm">
        Date and time
        <input
          className="mt-1 min-h-11 w-full rounded-lg border px-3"
          type="datetime-local"
          value={values.examAt}
          onChange={(e) => setValues((v) => ({ ...v, examAt: e.target.value }))}
        />
      </label>
      <label className="mt-4 block text-sm">
        Result
        <input
          className="mt-1 min-h-11 w-full rounded-lg border px-3"
          maxLength={500}
          value={values.examResult}
          onChange={(e) =>
            setValues((v) => ({ ...v, examResult: e.target.value }))
          }
        />
      </label>
      <label className="mt-4 block text-sm">
        Reason / remarks shown to the student
        <textarea
          className="mt-1 min-h-20 w-full rounded-lg border p-3"
          maxLength={2000}
          value={values.remarks}
          onChange={(e) =>
            setValues((v) => ({ ...v, remarks: e.target.value }))
          }
        />
      </label>
      <button
        disabled={busy}
        className="mt-4 rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
      >
        Save exam details
      </button>
    </form>
  );
}

function TravelDocumentEditor({ applicationId, kind, status, fileUrl, onSaved }: { applicationId: string; kind: "invitation" | "visa"; status: string; fileUrl: string | null; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const statuses = ["PENDING", "APPLIED", "UNDER_PROCESSING", "RECEIVED", "REJECTED", "ON_HOLD"];
  return <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">{kind === "visa" ? "Visa" : "Invitation"}</h2><label className="mt-3 block text-sm">Status<select className="mt-1 min-h-11 w-full rounded-lg border px-3" value={value} onChange={(e) => setValue(e.target.value)}>{statuses.map((item) => <option key={item}>{item}</option>)}</select></label>{error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}<button disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await workspaceApi.updateAdmissionTravelStatus(applicationId, kind, value); await onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Could not save status."); } finally { setBusy(false); } }} className="mt-3 rounded-lg border px-3 py-2 text-sm font-semibold">Save status</button>{fileUrl && <button onClick={() => window.open(`${api}${fileUrl}`, "_blank", "noopener,noreferrer")} className="ml-2 rounded-lg border px-3 py-2 text-sm font-semibold">View file</button>}<label className="ml-2 inline-flex cursor-pointer rounded-lg border px-3 py-2 text-sm font-semibold">Upload / replace file<input className="sr-only" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; setBusy(true); setError(""); try { await workspaceApi.uploadAdmissionTravelFile(applicationId, kind, file); await onSaved(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload file."); } finally { setBusy(false); } }} /></label></section>;
}

function FlightTicketEditor({ student, onSaved }: { student: Detail["student"]; onSaved: () => Promise<void> }) {
  const [status, setStatus] = useState(student.ticketStatus?.code ?? "PENDING");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState({ airline: student.airline ?? "", flightNumber: student.flightNumber ?? "", fromAirport: student.fromAirport ?? "", toAirport: student.toAirport ?? "", departureAt: student.departureAt?.slice(0, 16) ?? "", ticketRef: student.ticketRef ?? "" });
  return <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">Student flight ticket</h2><div className="mt-3 grid gap-3 sm:grid-cols-2">{(["airline", "flightNumber", "fromAirport", "toAirport", "ticketRef"] as const).map((key) => <label key={key} className="text-sm">{key}<input className="mt-1 min-h-10 w-full rounded-lg border px-3" value={fields[key]} onChange={(e) => setFields({ ...fields, [key]: e.target.value })} /></label>)}<label className="text-sm">Departure<input type="datetime-local" className="mt-1 min-h-10 w-full rounded-lg border px-3" value={fields.departureAt} onChange={(e) => setFields({ ...fields, departureAt: e.target.value })} /></label><label className="text-sm">Status<select className="mt-1 min-h-10 w-full rounded-lg border px-3" value={status} onChange={(e) => setStatus(e.target.value)}>{["PENDING", "BOOKING_IN_PROGRESS", "BOOKED", "CANCELLED", "RESCHEDULED"].map((value) => <option key={value}>{value}</option>)}</select></label></div>{error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}<button disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await workspaceApi.updateStudentFlightTicket(student.id, { ...fields, departureAt: new Date(fields.departureAt).toISOString(), status }); await onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Could not save ticket."); } finally { setBusy(false); } }} className="mt-3 rounded-lg border px-3 py-2 text-sm font-semibold">Save ticket</button>{student.flightTicketUrl && <button onClick={() => window.open(`${api}${student.flightTicketUrl}`, "_blank", "noopener,noreferrer")} className="ml-2 rounded-lg border px-3 py-2 text-sm font-semibold">View file</button>}<label className="ml-2 inline-flex cursor-pointer rounded-lg border px-3 py-2 text-sm font-semibold">Upload ticket<input className="sr-only" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={async (e) => { const file=e.target.files?.[0]; if(!file)return; setBusy(true); setError(""); try { await workspaceApi.uploadStudentFlightTicket(student.id,file); await onSaved(); } catch(reason) { setError(reason instanceof Error?reason.message:"Could not upload ticket."); } finally { setBusy(false); } }} /></label></section>;
}

function DocumentReviewActions({ applicationId, documentId, onSaved }: { applicationId: string; documentId: string; onSaved: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const review = async (status: "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "RE_UPLOAD_REQUIRED") => {
    if ((status === "REJECTED" || status === "RE_UPLOAD_REQUIRED") && !reason.trim()) {
      setError("Enter a reason when rejecting or requesting a re-upload.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await workspaceApi.reviewAdmissionDocument(applicationId, documentId, status, reason.trim() || undefined);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save document review.");
    } finally {
      setBusy(false);
    }
  };
  return <div className="mt-2 flex flex-wrap items-center gap-2">
    <input className="min-h-9 rounded-lg border px-2 text-xs" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for rejection / re-upload" />
    <button disabled={busy} onClick={() => void review("UNDER_REVIEW")} className="rounded-lg border px-2 py-1 text-xs">Under Review</button>
    <button disabled={busy} onClick={() => void review("APPROVED")} className="rounded-lg border px-2 py-1 text-xs">Approve</button>
    <button disabled={busy} onClick={() => void review("REJECTED")} className="rounded-lg border px-2 py-1 text-xs">Reject</button>
    <button disabled={busy} onClick={() => void review("RE_UPLOAD_REQUIRED")} className="rounded-lg border px-2 py-1 text-xs">Re-upload Required</button>
    {error && <p role="alert" className="w-full text-xs text-rose-700">{error}</p>}
  </div>;
}

function AssignmentEditor({ applicationId, assignedTo, onSaved }: { applicationId: string; assignedTo: Detail["assignedTo"]; onSaved: () => Promise<void> }) {
  const [employees, setEmployees] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [value, setValue] = useState(assignedTo?.id ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void workspaceApi.admissionApplicationAssignees(applicationId).then((result) => setEmployees(result.data ?? [])).catch((e) => setError(e instanceof Error ? e.message : "Could not load employees with college access."));
  }, [applicationId]);
  useEffect(() => setValue(assignedTo?.id ?? ""), [assignedTo?.id]);
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      if (value) await workspaceApi.assignAdmissionApplication(applicationId, value);
      else await workspaceApi.unassignAdmissionApplication(applicationId);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update assignment.");
    } finally {
      setBusy(false);
    }
  };
  return <section className="mt-4 rounded-xl border bg-white p-4"><p className="text-sm font-semibold">Application assignment</p><div className="mt-2 flex flex-wrap items-center gap-2"><select aria-label="Assigned Admission employee" className="min-h-10 rounded-lg border px-3 text-sm" value={value} onChange={(e) => setValue(e.target.value)}><option value="">Unassigned</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.email}</option>)}</select><button disabled={busy} onClick={() => void save()} className="rounded-lg border px-3 py-2 text-sm font-semibold">Save assignment</button></div>{error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}</section>;
}

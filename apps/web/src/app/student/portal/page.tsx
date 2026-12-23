"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../../lib/api";
import { StudentDocumentPreview } from "../../../components/student-document-preview";
import { NotificationBell } from "../../../components/notification-bell";
import {
  workspaceApi,
  type StudentPortalData,
} from "../../../lib/crm-workspace";
import InternalStudentPortal from "./internal-portal";

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const input =
  "mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus-visible:border-teal-600 focus-visible:ring-2 focus-visible:ring-teal-100 disabled:cursor-not-allowed disabled:bg-slate-50";
const button =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#126b68] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const secondary =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

const label = (value?: string | null) =>
  value
    ? value
        .replaceAll("_", " ")
        .toLowerCase()
        .replace(/\b\w/g, (letter) => letter.toUpperCase())
    : "—";

const statusClass = (status?: string | null) =>
  status === "VERIFIED"
    ? "bg-emerald-50 text-emerald-700"
    : status === "REJECTED"
      ? "bg-rose-50 text-rose-700"
      : "bg-amber-50 text-amber-700";

export default function StudentPortalPage() {
  const [data, setData] = useState<StudentPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [preferenceOne, setPreferenceOne] = useState("");
  const [preferenceTwo, setPreferenceTwo] = useState("");
  const [savingPreferences, setSavingPreferences] = useState(false);

  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentKind, setDocumentKind] = useState("UPLOAD");
  const [uploadingDocument, setUploadingDocument] = useState(false);
  const [preview, setPreview] = useState<{ fileName: string; fileUrl: string } | null>(null);

  const [paymentFile, setPaymentFile] = useState<File | null>(null);
  const [paymentStage, setPaymentStage] = useState("REGISTRATION");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentUtr, setPaymentUtr] = useState("");
  const [paymentDate, setPaymentDate] = useState("");
  const [uploadingPayment, setUploadingPayment] = useState(false);

  const reload = useCallback(async () => {
    const result = await workspaceApi.studentPortal();
    setData(result.data ?? null);
    const saved = result.data?.preferences ?? [];
    setPreferenceOne(
      saved.find((item) => item.preference === 1)?.collegeId ?? "",
    );
    setPreferenceTwo(
      saved.find((item) => item.preference === 2)?.collegeId ?? "",
    );
  }, []);

  useEffect(() => {
    let active = true;
    void reload()
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load the student portal.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reload]);

  async function savePreferences(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!preferenceOne || !preferenceTwo) {
      setError("Choose both college preferences.");
      return;
    }
    if (preferenceOne === preferenceTwo) {
      setError("First and second college preferences must be different.");
      return;
    }
    setSavingPreferences(true);
    try {
      await workspaceApi.saveStudentPreferences([preferenceOne, preferenceTwo]);
      await reload();
      setNotice("College preferences saved.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save college preferences.",
      );
    } finally {
      setSavingPreferences(false);
    }
  }

  async function uploadDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!documentFile) {
      setError("Choose a document file to upload.");
      return;
    }
    if (documentFile.size > 200 * 1024) {
      setError("Please reduce the file to 200 KB or less and upload it again.");
      return;
    }
    if (![".pdf", ".jpg", ".png", ".doc", ".docx"].includes(documentFile.name.slice(documentFile.name.lastIndexOf(".")).toLowerCase())) {
      setError("Upload a PDF, JPG, PNG, DOC, or DOCX file.");
      return;
    }
    setUploadingDocument(true);
    try {
      await workspaceApi.uploadStudentDocument(documentFile, documentKind);
      setDocumentFile(null);
      await reload();
      setNotice("Document uploaded successfully.");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not upload document.",
      );
    } finally {
      setUploadingDocument(false);
    }
  }

  async function uploadPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!paymentFile) {
      setError("Choose a payment proof file to upload.");
      return;
    }
    setUploadingPayment(true);
    try {
      await workspaceApi.uploadPaymentProof(paymentFile, {
        stage: paymentStage,
        amount: paymentAmount,
        utr: paymentUtr,
        paidOn: paymentDate || undefined,
      });
      setPaymentFile(null);
      setPaymentAmount("");
      setPaymentUtr("");
      setPaymentDate("");
      await reload();
      setNotice("Payment proof uploaded. It is pending verification.");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not upload payment proof.",
      );
    } finally {
      setUploadingPayment(false);
    }
  }

  if (loading)
    return (
      <main className="mx-auto max-w-5xl p-5 md:p-9">
        <div className={`${card} text-center text-sm text-slate-500`}>
          Loading student portal…
        </div>
      </main>
    );

  if (error && !data)
    return (
      <main className="mx-auto max-w-3xl p-5 md:p-9">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6">
          <h1 className="text-xl font-semibold text-rose-900">
            Student portal unavailable
          </h1>
          <p className="mt-2 text-sm text-rose-800">{error}</p>
          <Link
            href="/login"
            className="mt-4 inline-block rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
          >
            Go to sign in
          </Link>
        </div>
      </main>
    );

  if (!data?.isStudent)
    return (
      <main className="mx-auto max-w-3xl p-5 md:p-9">
        <div className={card}>
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">
            STUDENT PORTAL
          </p>
          <h1 className="mt-1 text-2xl font-semibold">This page is for students</h1>
          <p className="mt-2 text-sm text-slate-500">
            Your account is a staff account. Student profile, college
            preferences, documents, and payment proofs are only available when
            you sign in with a student account.
          </p>
          <Link
            href="/dashboard"
            className="mt-4 inline-flex rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#126b68]"
          >
            Back to dashboard
          </Link>
        </div>
      </main>
    );

  if (data.workspaceType === "INTERNAL") return <InternalStudentPortal initial={data} />;

  const profile = data.profile;
  const colleges = data.colleges ?? [];
  const preferences = data.preferences ?? [];
  const documents = data.documents ?? [];
  const payments = data.payments ?? [];

  return (
    <main className="mx-auto max-w-5xl p-5 md:p-9">
      {data.registrationConfirmed && <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 font-semibold text-emerald-800">Registration confirmed</div>}
      <div className="mb-3 flex justify-end"><NotificationBell fallbackHref="/student/portal" /></div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">
            STUDENT PORTAL
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Welcome, {profile?.fullName ?? "Student"}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Keep your profile, college preferences, documents, and payment proof
            up to date.
          </p>
        </div>
        <Link href="/dashboard" className={secondary}>
          Back to dashboard
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <section className={card}>
          <h2 className="font-semibold">Profile</h2>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            {[
              ["Full name", profile?.fullName],
              ["Email", profile?.email],
              ["Phone", profile?.phone],
              ["Registration no.", profile?.registrationNo],
              ["Registration ID", profile?.registrationId],
              ["Status", profile?.status],
              ["Branch", profile?.branch?.branchName],
              ["State", profile?.state?.name],
            ].map(([title, value]) => (
              <div key={String(title)}>
                <dt className="text-xs text-slate-500">{title}</dt>
                <dd className="mt-0.5 font-medium text-slate-800">
                  {value || "—"}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={card}>
          <h2 className="font-semibold">College preferences</h2>
          <p className="mt-1 text-xs text-slate-500">
            Choose your first and second college. They must be different.
          </p>
          {preferences.length > 0 && (
            <div className="mt-3 space-y-2">
              {preferences.map((preference) => (
                <div
                  key={preference.id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm"
                >
                  <span className="font-medium">
                    {preference.preference === 1 ? "First" : "Second"} choice
                  </span>
                  <span className="text-slate-600">
                    {preference.college?.name ?? "—"}
                  </span>
                </div>
              ))}
            </div>
          )}
          {colleges.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No colleges are available yet. Ask your counsellor to add colleges.
            </p>
          ) : (
            <form onSubmit={savePreferences} className="mt-4 space-y-3">
              <label className="block text-sm">
                <span className="text-slate-600">First preference</span>
                <select
                  className={input}
                  value={preferenceOne}
                  onChange={(event) => setPreferenceOne(event.target.value)}
                >
                  <option value="">Select a college…</option>
                  {colleges.map((college) => (
                    <option key={college.id} value={college.id}>
                      {college.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-slate-600">Second preference</span>
                <select
                  className={input}
                  value={preferenceTwo}
                  onChange={(event) => setPreferenceTwo(event.target.value)}
                >
                  <option value="">Select a college…</option>
                  {colleges.map((college) => (
                    <option key={college.id} value={college.id}>
                      {college.name}
                    </option>
                  ))}
                </select>
              </label>
              <button className={button} disabled={savingPreferences}>
                {savingPreferences ? "Saving…" : "Save preferences"}
              </button>
            </form>
          )}
        </section>

        <section className={card}>
          <h2 className="font-semibold">Documents</h2>
          <p className="mt-1 text-xs text-slate-500">
            Upload scanned copies or translations. Files are reviewed by your
            counsellor.
          </p>
          <p className="mt-1 text-xs text-slate-600">Allowed files: PDF, JPG, PNG, DOC, DOCX. Maximum size: 200 KB. Please reduce the file to 200 KB or less and upload it again if it is too large.</p>
          <div className="mt-4 space-y-2">
            {documents.length === 0 ? (
              <p className="text-sm text-slate-500">No documents uploaded yet.</p>
            ) : (
              documents.map((document) => (
                <div
                  key={document.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{document.fileName}</p>
                    <p className="text-xs text-slate-500">
                      {label(document.kind)} · version {document.version} ·{" "}
                      {document.status ?? "Pending"}
                    </p>
                  </div>
                  <button type="button" onClick={() => setPreview({ fileName: document.fileName, fileUrl: document.fileUrl })} className="text-xs font-semibold text-teal-700 hover:underline">View</button>
                </div>
              ))
            )}
          </div>
          <form onSubmit={uploadDocument} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-slate-600">Document type</span>
                <select
                  className={input}
                  value={documentKind}
                  onChange={(event) => setDocumentKind(event.target.value)}
                >
                  <option value="UPLOAD">Upload</option>
                  <option value="SCAN">Scan</option>
                  <option value="TRANSLATION">Translation</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-slate-600">File</span>
                <input
                  type="file"
                  className={input}
                  accept=".pdf,.jpg,.png,.doc,.docx"
                  onChange={(event) =>
                    setDocumentFile(event.target.files?.[0] ?? null)
                  }
                />
              </label>
            </div>
            <button className={button} disabled={uploadingDocument}>
              {uploadingDocument ? "Uploading…" : "Upload document"}
            </button>
          </form>
          {preview && <StudentDocumentPreview {...preview} onClose={() => setPreview(null)} />}
        </section>

        <section className={card}>
          <h2 id="payment-proof" className="font-semibold">Payment Proof</h2>
          <p className="mt-1 text-xs text-slate-500">
            Upload a screenshot or receipt for registration or remaining fees.
          </p>
          <div className="mt-4 space-y-2">
            {payments.length === 0 ? (
              <p className="text-sm text-slate-500">No payments recorded yet.</p>
            ) : (
              payments.map((payment) => (
                <div
                  key={payment.id}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {label(payment.stage)} · {payment.hasProof ? `Submitted ₹${payment.amount.toFixed(2)}` : "Not submitted"}{payment.amountPaid !== null && ` · Received ₹${payment.amountPaid.toFixed(2)}`}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(payment.status)}`}
                    >
                      {payment.hasProof ? label(payment.status) : "Not submitted"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Attempt {payment.attemptNo}
                    {payment.utr ? ` · UTR ${payment.utr}` : ""}
                    {payment.remarks ? ` · ${payment.remarks}` : ""}
                  </p>
                  {payment.proofUrl && (
                    <a
                      href={`${api}${payment.proofUrl}`}
                      className="mt-1 inline-block text-xs font-semibold text-teal-700 hover:underline"
                    >
                      View payment proof
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
          <form onSubmit={uploadPayment} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-slate-600">Payment stage</span>
                <select
                  className={input}
                  value={paymentStage}
                  onChange={(event) => setPaymentStage(event.target.value)}
                >
                  <option value="REGISTRATION">Registration</option>
                  <option value="REMAINING">Remaining</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-slate-600">Amount paid</span>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  className={input}
                  value={paymentAmount}
                  onChange={(event) => setPaymentAmount(event.target.value)}
                  placeholder="e.g. 25000"
                />
              </label>
              <label className="block text-sm">
                <span className="text-slate-600">UTR / reference</span>
                <input
                  className={input}
                  value={paymentUtr}
                  onChange={(event) => setPaymentUtr(event.target.value)}
                  placeholder="Bank reference number"
                />
              </label>
              <label className="block text-sm">
                <span className="text-slate-600">Paid on</span>
                <input
                  type="date"
                  className={input}
                  value={paymentDate}
                  onChange={(event) => setPaymentDate(event.target.value)}
                />
              </label>
            </div>
            <label className="block text-sm">
              <span className="text-slate-600">Payment proof</span>
              <input
                type="file"
                className={input}
                onChange={(event) =>
                  setPaymentFile(event.target.files?.[0] ?? null)
                }
              />
            </label>
            <button className={button} disabled={uploadingPayment}>
              {uploadingPayment ? "Uploading…" : payments.some((payment) => payment.status === "REJECTED") ? "Re-upload payment proof" : "Submit payment proof"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, CreditCard, Download, FileText, Plane, Upload } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { Input, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { studentsApi } from "@/lib/api";
import { openBlob, unwrapData } from "@/lib/api-client";
import { formatCurrency, statusLabelOf } from "@/lib/cn";
import type { StudentPortalData } from "@/lib/types";

const STEPPER = [
  "Registered",
  "Docs Uploaded",
  "Under Review",
  "Admission Letter",
  "Flight Ticket",
];

export default function StudentPortalPage() {
  const toast = useToast();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payUtr, setPayUtr] = useState("");
  const [payStage, setPayStage] = useState("REGISTRATION");
  const [payFile, setPayFile] = useState<File | null>(null);
  const [docTypeId, setDocTypeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [portalLoading, setPortalLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const load = async () => {
    setPortalLoading(true);
    setLoadError("");
    try {
      const res = await studentsApi.portalMe();
      setData(unwrapData<Record<string, unknown>>(res));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load the student portal.");
    } finally {
      setPortalLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Backend /api/student/me returns data:{profile, documents, payments, preferences, documentTypes, ...}
  const portal = data as unknown as StudentPortalData | null;
  const student = portal?.profile || null;
  const documents = portal?.documents || student?.documents || [];
  const payments = portal?.payments || student?.payments || [];
  const preferences = portal?.preferences || [];
  const documentTypes = portal?.documentTypes || [];
  const firstName =
    student?.firstName || student?.fullName?.split(" ")[0] || student?.name?.split(" ")[0] || "";
  const flightTicket = student?.flightTicket || null;

  const openFile = async (path: string) => {
    try {
      await openBlob(path);
    } catch (err) {
      toast.error("Could not open file", err instanceof Error ? err.message : "Error");
    }
  };

  const handleUploadPayProof = async () => {
    if (!payFile || !payAmount) {
      toast.error("Receipt file and amount are required");
      return;
    }
    setBusy(true);
    try {
      await studentsApi.uploadPaymentProof(payFile, {
        amount: payAmount,
        stage: payStage,
        utr: payUtr || undefined,
      });
      toast.success("Payment proof submitted", "Accounts team will verify it shortly.");
      setPayOpen(false);
      setPayFile(null);
      setPayAmount("");
      setPayUtr("");
      load();
    } catch (err) {
      toast.error("Upload failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const activeStep = flightTicket?.airline || flightTicket?.fileUrl
    ? 4
    : documents.length > 0
      ? 2
      : student
        ? 1
        : 0;

  if (portalLoading) {
    return (
      <AppShell>
        <PageHeader title="Student Portal" subtitle="Loading your admission journey…" />
        <Card className="p-5">
          <p className="text-sm text-ink-secondary">Loading your student portal…</p>
        </Card>
      </AppShell>
    );
  }

  if (loadError) {
    return (
      <AppShell>
        <PageHeader title="Student Portal" subtitle="Your portal data could not be loaded." />
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <p className="text-sm text-ink-secondary">{loadError}</p>
          <Button variant="secondary" onClick={load}>Retry</Button>
        </Card>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageHeader
        title={`Welcome back${firstName ? `, ${firstName}` : ""} 👋`}
        subtitle="Track your admission journey, upload academic documents, and download letters."
      />

      {portal && portal.isStudent === false && (
        <Card className="mb-6 p-5">
          <p className="text-sm text-ink-secondary">
            No student profile is linked to this account yet. Please contact your counsellor if you expected portal access.
          </p>
        </Card>
      )}

      {/* 5-Step Progress Stepper */}
      <Card className="mb-6 p-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STEPPER.map((label, idx) => (
            <div key={label} className="flex items-center gap-2">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  idx <= activeStep
                    ? "bg-brand text-white"
                    : "bg-slate-100 text-ink-muted"
                }`}
              >
                {idx < activeStep ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
              </div>
              <span
                className={`text-xs font-medium ${
                  idx <= activeStep ? "text-ink" : "text-ink-muted"
                }`}
              >
                {label}
              </span>
            </div>
          ))}
        </div>
      </Card>

      {/* 2x2 Action Cards matching Figma Design */}
      <div className="grid gap-5 md:grid-cols-2">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-ink">Academic Documents</h2>
                <p className="text-xs text-ink-muted">{documents.length} uploaded</p>
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-hover">
              <Upload className="h-3.5 w-3.5" /> Upload
              <input
                type="file"
                accept=".pdf,.jpg,.png,.doc,.docx"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (documentTypes.length > 0 && !docTypeId) {
                    toast.error("Choose a document type", "Select the document type before uploading.");
                    e.target.value = "";
                    return;
                  }
                  try {
                    await studentsApi.uploadDocument(f, "UPLOAD", docTypeId || undefined);
                    toast.success("Document uploaded");
                    load();
                  } catch (err) {
                    toast.error("Upload failed", err instanceof Error ? err.message : "Error");
                  }
                }}
              />
            </label>
          </div>
          {documentTypes.length > 0 && (
            <Select
              label="Document Type"
              placeholder="Select document type"
              value={docTypeId}
              onChange={(e) => setDocTypeId(e.target.value)}
              options={documentTypes.map((t) => ({ value: t.id, label: t.label }))}
            />
          )}
          <div className="divide-y divide-borderline">
            {documents.length === 0 ? (
              <p className="py-4 text-xs text-ink-muted">No documents uploaded yet (max 200 KB PDF/JPG/PNG).</p>
            ) : (
              documents.map((d) => (
                <div key={d.id} className="flex items-center justify-between py-2 text-xs">
                  <span className="truncate font-medium text-ink">{d.fileName || "Document"}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {d.fileUrl && (
                      <a
                        href={d.fileUrl}
                        onClick={(e) => { e.preventDefault(); openFile(d.fileUrl as string); }}
                        className="font-medium text-brand hover:underline"
                      >
                        Preview
                      </a>
                    )}
                    <StatusBadge status={typeof d.status === "string" ? d.status : d.status?.label} />
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Download className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-ink">Letters & Downloads</h2>
              <p className="text-xs text-ink-muted">Registration & admission PDFs</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => openFile("/api/student/me/registration-letter")}
            >
              Registration Letter
            </Button>
            {preferences.flatMap((pref) => {
              const collegeName = pref.college?.name || "College";
              const items: Array<{ key: string; label: string; url: string }> = [];
              if (pref.letterFileUrl) items.push({ key: `${pref.id}-letter`, label: `${collegeName} — Admission Letter`, url: pref.letterFileUrl });
              if (pref.invitationFileUrl) items.push({ key: `${pref.id}-invitation`, label: `${collegeName} — Invitation`, url: pref.invitationFileUrl });
              if (pref.visaFileUrl) items.push({ key: `${pref.id}-visa`, label: `${collegeName} — Visa`, url: pref.visaFileUrl });
              return items;
            }).map((item) => (
              <Button
                key={item.key}
                size="sm"
                variant="secondary"
                icon={<Download className="h-3.5 w-3.5" />}
                onClick={() => openFile(item.url)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <CreditCard className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-ink">Payment Proofs</h2>
                <p className="text-xs text-ink-muted">{payments.length} submitted</p>
              </div>
            </div>
            <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => setPayOpen(true)}>
              Upload Receipt
            </Button>
          </div>
          <div className="divide-y divide-borderline">
            {payments.length === 0 ? (
              <p className="py-4 text-xs text-ink-muted">No payment receipts submitted yet.</p>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between py-2 text-xs">
                  <span className="font-medium text-ink">{formatCurrency(p.amountPaid ?? p.amount)}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {p.proofUrl && (
                      <a
                        href={p.proofUrl}
                        onClick={(e) => { e.preventDefault(); openFile(p.proofUrl as string); }}
                        className="font-medium text-brand hover:underline"
                      >
                        Receipt
                      </a>
                    )}
                    <StatusBadge status={p.status} />
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Plane className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-ink">Flight Ticket</h2>
              <p className="text-xs text-ink-muted">
                {flightTicket?.airline
                  ? `${flightTicket.airline} • ${flightTicket.flightNumber || ""}${flightTicket.reference ? ` • Ref ${flightTicket.reference}` : ""}${statusLabelOf(flightTicket.status) ? ` • ${statusLabelOf(flightTicket.status)}` : ""}`
                  : "Not issued yet"}
              </p>
            </div>
          </div>
          {flightTicket?.fileUrl && (
            <Button
              size="sm"
              variant="secondary"
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={() => openFile(flightTicket.fileUrl as string)}
            >
              Download Ticket
            </Button>
          )}
        </Card>
      </div>

      <Modal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        title="Upload Payment Proof"
        subtitle="Accepted formats: PDF, JPG, PNG (max 2 MB)."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button loading={busy} onClick={handleUploadPayProof}>Submit Proof</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select
            label="Payment Stage"
            value={payStage}
            onChange={(e) => setPayStage(e.target.value)}
            options={[
              { value: "REGISTRATION", label: "Registration Fee" },
              { value: "REMAINING", label: "Remaining Fee" },
            ]}
          />
          <Input label="Amount Paid (INR)" type="number" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          <Input label="UTR / Transaction Ref" value={payUtr} onChange={(e) => setPayUtr(e.target.value)} />
          <div>
            <label className="text-xs font-medium text-ink">Receipt File</label>
            <input type="file" className="mt-1 block text-xs" onChange={(e) => setPayFile(e.target.files?.[0] || null)} />
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}

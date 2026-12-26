"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, ExternalLink, XCircle } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { KpiCard } from "@/components/ui/Card";
import { Tabs } from "@/components/ui/Tabs";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input, Textarea } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { paymentsApi } from "@/lib/api";
import { apiBlob, unwrapData } from "@/lib/api-client";
import { cn, formatCurrency, formatDate } from "@/lib/cn";
import type { PaymentRecord } from "@/lib/types";

export default function PaymentsPage() {
  const toast = useToast();
  const [statusTab, setStatusTab] = useState("ALL");
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [canDecide, setCanDecide] = useState(false);
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  const [active, setActive] = useState<PaymentRecord | null>(null);
  const [decision, setDecision] = useState<"VERIFIED" | "REJECTED">("VERIFIED");
  const [utr, setUtr] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, countRes] = await Promise.all([
        paymentsApi.list(statusTab === "ALL" ? undefined : statusTab),
        paymentsApi.counts().catch(() => null),
      ]);
      const data = unwrapData<{ payments?: PaymentRecord[]; canDecide?: boolean } | PaymentRecord[]>(listRes);
      const list = Array.isArray(data) ? data : data?.payments || [];
      setPayments(list);
      setCanDecide(Array.isArray(data) ? false : Boolean(data?.canDecide));
      if (countRes) setCounts(unwrapData<Record<string, number>>(countRes) || {});
    } catch (err) {
      toast.error("Failed to load payments", err instanceof Error ? err.message : "Error");
    } finally {
      setLoading(false);
    }
  }, [statusTab, toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!active?.hasProof) {
      setProofUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    apiBlob(`/api/organization/payments/${active.id}/proof`)
      .then(({ url }) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setProofUrl(url);
      })
      .catch(() => setProofUrl(null));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [active]);

  const openVerify = (p: PaymentRecord) => {
    if (!canDecide) return;
    setActive(p);
    setDecision("VERIFIED");
    setUtr(p.utr || "");
    setAmountPaid(String(p.amountPaid ?? p.amount ?? ""));
    setRemarks("");
  };

  const handleConfirm = async () => {
    if (!active) return;
    if (decision === "VERIFIED") {
      if (!utr.trim()) {
        toast.error("UTR is required to verify a payment");
        return;
      }
      if (!amountPaid || Number(amountPaid) <= 0) {
        toast.error("Verified amount must be greater than zero");
        return;
      }
    } else if (!remarks.trim()) {
      toast.error("Rejection reason is required");
      return;
    }
    setSaving(true);
    try {
      await paymentsApi.verify(active.id, {
        decision,
        ...(utr.trim() ? { utr: utr.trim() } : {}),
        ...(amountPaid ? { amountPaid: Number(amountPaid) } : {}),
        ...(decision === "REJECTED" ? { reason: remarks.trim() } : { remarks: remarks.trim() }),
      });
      toast.success(
        decision === "VERIFIED" ? "Payment verified — receipt updated" : "Payment rejected",
      );
      setActive(null);
      load();
    } catch (err) {
      toast.error("Verification failed", err instanceof Error ? err.message : "Error");
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<PaymentRecord>[] = [
    { key: "id", header: "Payment ID", render: (r) => <span className="font-mono text-xs">{r.id.slice(0, 10)}</span> },
    {
      key: "student",
      header: "Student",
      render: (r) =>
        r.student?.fullName ||
        r.student?.name ||
        [r.student?.firstName, r.student?.lastName].filter(Boolean).join(" ") ||
        "—",
    },
    { key: "stage", header: "Stage", render: (r) => r.stage || "REGISTRATION" },
    { key: "amount", header: "Amount", render: (r) => <span className="font-medium">{formatCurrency(r.amountPaid ?? r.amount)}</span> },
    { key: "date", header: "Submitted", render: (r) => formatDate(r.paidOn || r.createdAt) },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    ...(canDecide
      ? [
          {
            key: "action",
            header: "Review",
            render: (r: PaymentRecord) => (
              <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); openVerify(r); }}>
                Review Proof
              </Button>
            ),
          } as Column<PaymentRecord>,
        ]
      : []),
  ];

  return (
    <AppShell>
      <PageHeader
        title="Payments & Verification Queue"
        subtitle="Inspect submitted bank transfer receipts and approve or reject with remarks."
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <KpiCard label="Pending Verification" value={counts.pending ?? counts.PENDING ?? 0} icon={<Clock className="h-4 w-4" />} tone="amber" />
        <KpiCard label="Verified" value={counts.verified ?? counts.VERIFIED ?? 0} icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" />
        <KpiCard label="Rejected" value={counts.rejected ?? counts.REJECTED ?? 0} icon={<XCircle className="h-4 w-4" />} tone="rose" />
      </div>

      <Tabs
        className="mb-4"
        active={statusTab}
        onChange={setStatusTab}
        items={[
          { id: "ALL", label: "All" },
          { id: "PENDING", label: "Pending Review", count: counts.pending ?? counts.PENDING },
          { id: "VERIFIED", label: "Verified", count: counts.verified ?? counts.VERIFIED },
          { id: "REJECTED", label: "Rejected", count: counts.rejected ?? counts.REJECTED },
        ]}
      />

      <DataTable
        columns={columns}
        rows={payments}
        rowKey={(r) => r.id}
        loading={loading}
        onRowClick={openVerify}
      />

      {/* Split Proof Verification Modal matching Figma Design */}
      <Modal
        open={Boolean(active)}
        onClose={() => setActive(null)}
        title={`Verify Payment Proof — ${active?.id.slice(0, 10) || ""}`}
        size="xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setActive(null)}>Cancel</Button>
            <Button loading={saving} onClick={handleConfirm}>Confirm Verification</Button>
          </>
        }
      >
        {active && (
          <div className="grid gap-5 md:grid-cols-2">
            {/* Left: Receipt Preview */}
            <div className="flex flex-col justify-between rounded-xl border border-borderline bg-slate-50 p-4">
              {active.hasProof && proofUrl ? (
                <iframe
                  src={proofUrl}
                  title="Payment proof preview"
                  className="h-72 w-full rounded-lg border border-borderline bg-white"
                />
              ) : (
                <div className="flex h-72 items-center justify-center rounded-lg border border-dashed border-borderline bg-white text-xs text-ink-muted">
                  No receipt file attached
                </div>
              )}
              {active.hasProof && (
                <a
                  href={proofUrl || `/api/organization/payments/${active.id}/proof`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-brand hover:underline"
                >
                  Open full receipt <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {/* Right: Decision Controls */}
            <div className="space-y-4">
              <div className="rounded-xl border border-borderline bg-slate-50/70 p-3.5 text-xs space-y-1">
                <p><span className="text-ink-muted">Student:</span> <strong className="text-ink">{active.student?.fullName || active.student?.name || "—"}</strong></p>
                <p><span className="text-ink-muted">Stage:</span> <strong className="text-ink">{active.stage || "REGISTRATION"}</strong></p>
                <p><span className="text-ink-muted">Declared Amount:</span> <strong className="text-ink">{formatCurrency(active.amountPaid ?? active.amount)}</strong></p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDecision("VERIFIED")}
                  className={cn(
                    "rounded-xl border p-3 text-left text-xs font-semibold transition-all",
                    decision === "VERIFIED"
                      ? "border-emerald-400 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300"
                      : "border-borderline bg-white text-ink-secondary hover:bg-subtle",
                  )}
                >
                  <CheckCircle2 className="mb-1 h-4 w-4 text-emerald-600" />
                  Approve & Verify
                </button>
                <button
                  type="button"
                  onClick={() => setDecision("REJECTED")}
                  className={cn(
                    "rounded-xl border p-3 text-left text-xs font-semibold transition-all",
                    decision === "REJECTED"
                      ? "border-rose-400 bg-rose-50 text-rose-800 ring-1 ring-rose-300"
                      : "border-borderline bg-white text-ink-secondary hover:bg-subtle",
                  )}
                >
                  <XCircle className="mb-1 h-4 w-4 text-rose-600" />
                  Reject Payment
                </button>
              </div>

              <Input label="UTR / Reference" value={utr} onChange={(e) => setUtr(e.target.value)} />
              <Input label="Verified Amount (INR)" type="number" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} />
              <Textarea
                label={decision === "REJECTED" ? "Rejection Reason" : "Verification Remarks"}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Add verification note…"
              />
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}

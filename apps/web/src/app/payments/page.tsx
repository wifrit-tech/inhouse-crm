"use client";

import React, { useCallback, useState } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { KpiCard } from "@/components/ui/Card";
import { Tabs } from "@/components/ui/Tabs";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { useLayout } from "@/features/layouts/useLayout";
import { OnlinePaymentDetails, canViewOnlineDetails } from "@/features/payments/OnlinePaymentDetails";
import { VerifyPaymentModal } from "@/features/payments/VerifyPaymentModal";
import { paymentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/cn";
import type { PaymentRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export default function PaymentsPage() {
  const toast = useToast();
  const { session } = useAuth();
  const canViewOnline = canViewOnlineDetails(session?.user.role);
  const [statusTab, setStatusTab] = useState("ALL");
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [canDecide, setCanDecide] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [listLayout, setListLayout] = useState<unknown>();
  const { arrange, bar: previewBar } = useLayout("payments", listLayout);
  const [loading, setLoading] = useState(true);

  const [active, setActive] = useState<PaymentRecord | null>(null);
  const [onlineId, setOnlineId] = useState<string | null>(null);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const [listRes, countRes] = await Promise.all([
        paymentsApi.list(statusTab === "ALL" ? undefined : statusTab),
        paymentsApi.counts().catch(() => null),
      ]);
      if (!run.isCurrent()) return;
      const data = unwrapData<{ payments?: PaymentRecord[]; canDecide?: boolean; layout?: unknown } | PaymentRecord[]>(listRes);
      const list = Array.isArray(data) ? data : data?.payments || [];
      setPayments(list);
      setListLayout(Array.isArray(data) ? undefined : data?.layout);
      setCanDecide(Array.isArray(data) ? false : Boolean(data?.canDecide));
      if (countRes) setCounts(unwrapData<Record<string, number>>(countRes) || {});
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Failed to load payments", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [statusTab, toast]);

  const reload = useLiveData(load);

  const openVerify = (p: PaymentRecord) => {
    if (p.paidOnline) {
      if (canViewOnline) setOnlineId(p.id);
    } else if (canDecide) setActive(p);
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
    ...(canDecide || canViewOnline
      ? [
          {
            key: "action",
            header: "Review",
            render: (r: PaymentRecord) => !(r.paidOnline ? canViewOnline : canDecide) ? (r.paidOnline ? "Paid online" : "—") : (
              <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); openVerify(r); }}>
                {r.paidOnline ? "View Details" : "Review Proof"}
              </Button>
            ),
          } as Column<PaymentRecord>,
        ]
      : []),
  ];

  return (
    <AppShell>
      {previewBar}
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
        columns={arrange(columns)}
        rows={payments}
        rowKey={(r) => r.id}
        loading={loading}
        onRowClick={openVerify}
      />

      <OnlinePaymentDetails paymentId={onlineId} onClose={() => setOnlineId(null)} />
      <VerifyPaymentModal payment={active} onClose={() => setActive(null)} onVerified={reload} />
    </AppShell>
  );
}

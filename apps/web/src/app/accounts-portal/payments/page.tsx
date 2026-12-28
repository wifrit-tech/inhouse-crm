"use client";

import { useState } from "react";
import { usePayments, type PaymentStatusKey } from "@/features/payments/PaymentsProvider";
import { OnlinePaymentDetails } from "@/features/payments/OnlinePaymentDetails";
import { VerifyPaymentModal } from "@/features/payments/VerifyPaymentModal";
import { cn, formatCurrency, formatDate } from "@/lib/cn";
import type { PaymentRecord } from "@/lib/types";
import { PaymentStatusPill, PortalHeading, portalCard } from "../portal-ui";

const tabs: { id: "ALL" | PaymentStatusKey; label: string }[] = [
  { id: "ALL", label: "All" },
  { id: "PENDING", label: "Pending Review" },
  { id: "VERIFIED", label: "Verified" },
  { id: "REJECTED", label: "Rejected" },
];

const headers = ["Payment ID", "Student", "Stage", "Amount", "Submitted", "Status", "Review"];

export default function AccountsPaymentsPage() {
  const { payments, counts, canDecide, status, reload } = usePayments();
  const [tab, setTab] = useState<"ALL" | PaymentStatusKey>("ALL");
  const [active, setActive] = useState<PaymentRecord | null>(null);
  const [onlineId, setOnlineId] = useState<string | null>(null);
  const rows = tab === "ALL" ? payments : payments.filter((p) => p.status === tab);

  return (
    <div className="space-y-6 pt-6">
      <PortalHeading
        title="Payments & Verification Queue"
        subtitle="Inspect submitted bank transfer receipts and approve or reject with remarks."
      />

      <div className={cn(portalCard, "overflow-hidden")}>
        <div className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3">
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs",
                tab === id
                  ? "bg-indigo-50 font-semibold text-[#5B45FF]"
                  : "font-medium text-slate-600 hover:bg-slate-50",
              )}
            >
              {id === "ALL" || status !== "ready" ? label : `${label} (${counts[id]})`}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                {headers.map((header) => (
                  <th key={header} className={cn("whitespace-nowrap px-5 py-3", header === "Review" && "text-right")}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={headers.length} className="px-5 py-12 text-center text-slate-500">
                    {status === "loading"
                      ? "Loading payments…"
                      : status === "error"
                        ? "Payments could not be loaded. Refresh the page to try again."
                        : "No payments found."}
                  </td>
                </tr>
              ) : (
                rows.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600">{p.id.slice(0, 10)}</td>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{p.student?.fullName || "—"}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{p.stage}</td>
                    <td className="px-5 py-3.5 font-semibold text-slate-900">{formatCurrency(p.amountPaid ?? p.amount)}</td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-xs text-slate-500">{formatDate(p.submittedAt)}</td>
                    <td className="px-5 py-3.5"><PaymentStatusPill status={p.status} /></td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={!p.paidOnline && !canDecide}
                        onClick={() => p.paidOnline ? setOnlineId(p.id) : setActive(p)}
                        className="whitespace-nowrap rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-[#5B45FF] hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {p.paidOnline ? "View Details" : "Review Proof"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <OnlinePaymentDetails paymentId={onlineId} onClose={() => setOnlineId(null)} />
      <VerifyPaymentModal payment={active} onClose={() => setActive(null)} onVerified={reload} />
    </div>
  );
}

"use client";

import Link from "next/link";
import { Clock, IndianRupee, Receipt, XCircle } from "lucide-react";
import { usePayments } from "@/features/payments/PaymentsProvider";
import { cn, formatCurrency } from "@/lib/cn";
import { PaymentStatusPill, PortalHeading, portalCard } from "./portal-ui";

export default function AccountsDashboardPage() {
  const { payments, counts, totalCollected, status } = usePayments();
  // Never show zeros that could be mistaken for real totals.
  const show = (value: string | number) => (status === "ready" ? value : "—");
  const recent = payments.slice(0, 3);

  const cards = [
    { label: "Total Payments", value: show(counts.ALL), hint: "All submitted proofs", hintClass: "text-emerald-600", icon: Receipt, iconClass: "bg-indigo-50 text-[#5B45FF]" },
    { label: "Total Amount Collected", value: show(formatCurrency(totalCollected)), hint: "Verified & approved", hintClass: "text-emerald-600", icon: IndianRupee, iconClass: "bg-emerald-50 text-emerald-600" },
    { label: "Pending Verification", value: show(counts.PENDING), hint: "Needs review", hintClass: "text-amber-600", icon: Clock, iconClass: "bg-amber-50 text-amber-600" },
    { label: "Rejected", value: show(counts.REJECTED), hint: "Invalid / mismatch", hintClass: "text-rose-600", icon: XCircle, iconClass: "bg-rose-50 text-rose-600" },
  ];

  return (
    <div className="space-y-6">
      <PortalHeading
        title="Accounts Dashboard"
        subtitle="Overview of total payments received, collected amount, pending verifications, and rejected receipts."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(({ label, value, hint, hintClass, icon: Icon, iconClass }) => (
          <div key={label} className={cn(portalCard, "flex items-center justify-between p-5")}>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
              <p className={cn("mt-1 text-xs", hintClass)}>{hint}</p>
            </div>
            <div className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", iconClass)}>
              <Icon className="h-5 w-5" />
            </div>
          </div>
        ))}
      </div>

      <div className={cn(portalCard, "space-y-4 p-5")}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">Recent Payment Activity</h2>
          <Link
            href="/accounts-portal/payments"
            className="shrink-0 text-xs font-semibold text-[#5B45FF] hover:underline"
          >
            Go to Verification Queue →
          </Link>
        </div>
        {recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            {status === "loading"
              ? "Loading payments…"
              : status === "error"
                ? "Payments could not be loaded. Refresh the page to try again."
                : "No payments have been submitted yet."}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-slate-900">{p.student?.fullName || "—"}</span>{" "}
                  <span className="text-xs text-slate-500">• {p.stage}</span>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-semibold">{formatCurrency(p.amountPaid ?? p.amount)}</span>
                  <PaymentStatusPill status={p.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

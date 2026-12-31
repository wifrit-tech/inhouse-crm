"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Circle, KeyRound, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { ChangePasswordModal } from "@/features/auth/ChangePasswordModal";
import { OnlinePaymentStatus } from "@/features/payments/OnlinePaymentStatus";
import { RegistrationPayment } from "@/features/payments/registration/RegistrationPayment";
import { studentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/cn";
import type { StudentPortalData } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { portalStages } from "./portal-model";

export default function StudentDashboardPage() {
  const [portal, setPortal] = useState<StudentPortalData | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const toast = useToast();
  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<StudentPortalData>(await studentsApi.portalMe());
      if (run.isCurrent()) setPortal(data);
    } catch { if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load student data"); }
  }, [toast]);
  const reload = useLiveData(load);
  const stages = useMemo(() => portal ? portalStages(portal) : [], [portal]);
  const progress = stages.length ? Math.round(stages.filter((item) => item.status === "Completed").length / stages.length * 100) : 0;
  const profile = portal?.profile;
  const paymentLink = portal?.paymentLink;

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-3xl font-semibold tracking-tight text-ink">Welcome back{profile?.firstName ? `, ${profile.firstName}` : ""}</h2><p className="mt-1 text-sm text-ink-secondary">Here&apos;s an overview of your application progress.</p></div><Button variant="secondary" icon={<KeyRound className="h-4 w-4" />} onClick={() => setPasswordOpen(true)}>Change Password</Button></div>
    <OnlinePaymentStatus confirmed={Boolean(portal?.registrationConfirmed)} onResult={reload} />
    <Card className="p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-ink">Application Process Tracker</h2>
      <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-7 lg:gap-x-0">
        {stages.map((item, index) => <div key={item.label} className="relative flex flex-col items-center text-center">
          <span className={`z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 ${item.status === "Completed" ? "border-brand bg-brand text-white" : ["Rejected", "Failed"].includes(item.status) ? "border-rose-500 bg-white text-rose-600" : item.status === "In progress" ? "border-brand bg-white text-brand" : "border-slate-300 bg-white text-slate-300"}`}>{item.status === "Completed" ? <Check className="h-4 w-4" /> : ["Rejected", "Failed"].includes(item.status) ? <X className="h-4 w-4" /> : <Circle className="h-3 w-3 fill-current" />}</span>
          {index < stages.length - 1 && <span className={`absolute left-1/2 top-4 hidden h-0.5 w-full lg:block ${item.status === "Completed" ? "bg-brand" : "border-t-2 border-dashed border-slate-300"}`} />}
          <span className="mt-2 text-sm font-medium text-ink">{item.label}</span><span className="mt-1 px-1 text-xs text-ink-muted">{item.detail}</span>
        </div>)}
      </div>
    </Card>
    <RegistrationPayment onChanged={reload} />
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5 sm:p-6"><h2 className="flex items-center gap-2 text-lg font-semibold text-ink"><UserRound className="h-5 w-5" />Student Profile</h2>
        <dl className="mt-4 divide-y divide-borderline">
          {[["Student ID", profile?.registrationId], ["Country", portal?.preferences?.[0]?.college?.country], ["University", portal?.preferences?.[0]?.college?.name], ["City", portal?.preferences?.[0]?.college?.city], ["Counsellor", portal?.counsellor?.name]].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-3 text-sm"><dt className="text-ink-secondary">{label}</dt><dd className="text-right font-medium text-ink">{value || "Not available"}</dd></div>)}
        </dl><Link className="mt-2 inline-block text-sm font-medium text-brand hover:underline" href="/student-portal/form-update">Update registration details</Link>
      </Card>
      <div className="space-y-5">
        <Card className="p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-ink">Student Current Status</h2><span className="font-semibold text-ink">{progress}%</span></div>
          <div className="mt-3 h-2 rounded-full bg-slate-200"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${progress}%` }} /></div>
          <div className="mt-4 space-y-3">{stages.map((item) => <div key={item.label} className="flex items-center justify-between gap-2 text-sm"><span className="text-ink">{item.label}</span><span className={`rounded-full px-2.5 py-1 text-xs ${item.status === "Completed" ? "bg-emerald-50 text-emerald-700" : ["Rejected", "Failed"].includes(item.status) ? "bg-rose-50 text-rose-700" : item.status === "In progress" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"}`}>{item.status}</span></div>)}</div>
        </Card>
        <Card className="p-5 sm:p-6"><div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-ink">Payments and Receipts</h2><p className="mt-1 text-sm text-ink-secondary">All your payments, their status and files.</p></div><Link className="shrink-0 text-sm font-medium text-brand hover:underline" href="/student-portal/payments">View Payments</Link></div>
          {paymentLink?.shortUrl && <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-borderline bg-brand-soft/40 p-4">
            <div><p className="text-sm font-medium text-ink">Registration fee: {formatCurrency(paymentLink.amount)}</p><p className="mt-0.5 text-xs text-ink-secondary">Pay online by {formatDate(paymentLink.expiresAt)}. No receipt upload is needed.</p></div>
            <a href={paymentLink.shortUrl} className="shrink-0 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white">Pay online</a>
          </div>}
        </Card>
      </div>
    </div>
    <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
  </div>;
}

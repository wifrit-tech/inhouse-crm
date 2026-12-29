"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Circle, FileText, KeyRound, Upload, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { ChangePasswordModal } from "@/features/auth/ChangePasswordModal";
import { OnlinePaymentStatus } from "@/features/payments/OnlinePaymentStatus";
import { studentsApi } from "@/lib/api";
import { openBlob, unwrapData } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/cn";
import type { StudentPortalData } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { portalStages } from "./portal-model";

export default function StudentDashboardPage() {
  const [portal, setPortal] = useState<StudentPortalData | null>(null);
  const [busy, setBusy] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [paymentFile, setPaymentFile] = useState<File | null>(null);
  const [amount, setAmount] = useState("");
  const [utr, setUtr] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [stage, setStage] = useState("REGISTRATION");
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
  const proofs = portal?.payments || [];
  const paymentLink = portal?.paymentLink;

  const submitPayment = async () => {
    if (!paymentFile || !amount || !utr.trim() || !paidOn) { toast.error("Receipt file, amount, UTR and payment date are required"); return; }
    setBusy(true);
    try {
      await studentsApi.uploadPaymentProof(paymentFile, { amount, stage, utr: utr.trim(), paidOn });
      toast.success("Payment proof submitted", "It will be reviewed by the Accounts team.");
      setPaymentOpen(false); setPaymentFile(null); setAmount(""); setUtr(""); setPaidOn(""); await reload();
    } catch (error) { toast.error("Upload failed", error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  };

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
        <Card className="p-5 sm:p-6"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-ink">Payment Proofs</h2><Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => setPaymentOpen(true)}>Upload Receipt</Button></div>
          {paymentLink?.shortUrl && <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-borderline bg-brand-soft/40 p-4">
            <div><p className="text-sm font-medium text-ink">Registration fee: {formatCurrency(paymentLink.amount)}</p><p className="mt-0.5 text-xs text-ink-secondary">Pay online by {formatDate(paymentLink.expiresAt)}. No receipt upload is needed.</p></div>
            <a href={paymentLink.shortUrl} className="shrink-0 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white">Pay online</a>
          </div>}
          {proofs.length ? <div className="mt-3 divide-y divide-borderline">{proofs.map((payment) => <div key={payment.id} className="flex items-center justify-between gap-3 py-3 text-sm"><span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-ink-muted" />{payment.stage || "Payment"} · ₹{payment.amountPaid ?? payment.amount ?? "Not available"}</span><span className="flex items-center gap-3"><span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-700">{payment.status || "Not available"}</span>{payment.proofUrl && <button className="text-brand" onClick={() => void openBlob(payment.proofUrl!)}>Receipt</button>}</span></div>)}</div> : <p className="mt-4 text-sm text-ink-muted">No payment receipts submitted yet.</p>}
        </Card>
      </div>
    </div>
    <ChangePasswordModal open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    <Modal open={paymentOpen} onClose={() => setPaymentOpen(false)} title="Upload Payment Receipt" subtitle="Accepted formats: PDF, JPG, PNG (max 2 MB)." size="sm" footer={<><Button variant="secondary" onClick={() => setPaymentOpen(false)}>Cancel</Button><Button loading={busy} onClick={submitPayment}>Submit Receipt</Button></>}>
      <div className="space-y-3"><label className="block text-xs font-medium text-ink">Payment stage<select className="mt-1 h-9 w-full rounded-lg border border-borderline bg-white px-3 text-sm" value={stage} onChange={(event) => setStage(event.target.value)}><option value="REGISTRATION">Registration Fee</option><option value="REMAINING">Remaining Fee</option></select></label><Input label="Amount Paid (INR)" type="number" min="0.01" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /><Input label="UTR / Transaction Ref" required maxLength={100} value={utr} onChange={(event) => setUtr(event.target.value)} /><Input label="Payment Date" type="date" required value={paidOn} onChange={(event) => setPaidOn(event.target.value)} /><label className="block text-xs font-medium text-ink">Receipt file<input className="mt-1 block w-full text-xs" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(event) => setPaymentFile(event.target.files?.[0] || null)} /></label></div>
    </Modal>
  </div>;
}

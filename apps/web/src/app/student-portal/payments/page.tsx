"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { CreditCard, ReceiptIndianRupee, Upload } from "lucide-react";
import { feeProgress, type FeeBadge, type FeeFigures } from "@crm/shared/fee-progress";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { money } from "@/features/payments/registration/registration-payment";
import { DownloadButton, FileButtons, PaymentDetailsModal, PaymentNotes } from "@/features/payments/student/PaymentDetailsModal";
import { ReceiptModal } from "@/features/payments/student/ReceiptModal";
import { PAYMENT_KIND, PAYMENT_STATUS, paymentFiles, readStudentPayments, STUDENT_REFUND_STATUS, type StudentPayment, type StudentPaymentsData, type StudentRefund } from "@/features/payments/student/student-payments";
import { cn, formatDate } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

function FeeCard({ title, refunded = 0, children, ...fee }: FeeFigures & { title: string; refunded?: number; children?: React.ReactNode }) {
  const { total, paid, concession = 0, pending = 0, chequesPending = 0, remaining, excess } = fee;
  const { percent, pendingPercent, badges } = feeProgress(fee);
  const badge: Record<FeeBadge, readonly [BadgeTone, string]> = {
    PAID: ["emerald", "Fully paid"],
    REMAINING: ["slate", `${money(remaining)} remaining`],
    CHEQUE_PENDING: ["amber", "Cheque not cleared"],
    CHECKING: ["amber", "Being checked"],
    EXCESS: ["sky", `${money(excess)} Excess`],
  };
  const extra = ([["Pending", pending, "text-amber-700"], ["Cheques Not Cleared", chequesPending, "text-amber-700"], ["Concession", concession, ""], ["Excess", excess, "text-sky-700"], ["Refunded", refunded, ""]] as const).filter(([, value]) => value > 0);
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-ink">{title}</h3>
        <div className="flex flex-wrap gap-1.5">{badges.map((name) => <Badge key={name} tone={badge[name][0]}>{badge[name][1]}</Badge>)}</div>
      </div>
      <p className="mt-4 text-sm text-ink-secondary"><span className="text-3xl font-semibold tracking-tight tabular-nums text-ink">{money(paid)}</span> paid{total > 0 && ` of ${money(total)}`}</p>
      <div role="progressbar" aria-label={`${title} paid`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-200">
        <div className="bg-emerald-500 transition-all" style={{ width: `${percent}%` }} />
        <div className="bg-amber-400 transition-all" style={{ width: `${pendingPercent}%` }} />
      </div>
      <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
        {([["Total Fee", total, ""], ["Remaining", remaining, ""], ...extra] as const).map(([label, value, tone]) => (
          <div key={label}><dt className="text-xs text-ink-secondary">{label}</dt><dd className={cn("mt-0.5 font-semibold tabular-nums text-ink", tone)}>{money(value)}</dd></div>
        ))}
      </dl>
      {children}
    </Card>
  );
}

function RefundRow({ refund }: { refund: StudentRefund }) {
  const { label, tone, text } = STUDENT_REFUND_STATUS[refund.status];
  const details = [refund.date && `Refunded on ${formatDate(refund.date)}`, refund.reference && `UTR ${refund.reference}`].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><span className="font-semibold tabular-nums text-ink">{money(refund.amount)}</span><Badge tone={tone}>{label}</Badge></div>
        <p className="mt-1 break-words text-sm text-ink-secondary">{details.length ? details.join(" · ") : text}</p>
      </div>
      {refund.file && <div className="flex items-center gap-2"><FileButtons path={refund.file} name={`refund proof of ${money(refund.amount)}`} saveAs={`Refund ${refund.date}`} /></div>}
    </li>
  );
}

function PaymentRow({ payment, onOpen }: { payment: StudentPayment; onOpen: () => void }) {
  const { label, tone } = PAYMENT_STATUS[payment.status];
  const files = paymentFiles(payment);
  const Icon = payment.hasOnlineDetails ? CreditCard : ReceiptIndianRupee;
  return (
    <li className="flex flex-col gap-3 p-4 transition-colors hover:bg-subtle/60 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><Icon className="h-5 w-5" /></span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><span className="font-semibold tabular-nums text-ink">{money(payment.amount)}</span><Badge tone={tone}>{label}</Badge></div>
          <p className="mt-1 break-words text-sm text-ink-secondary">{[PAYMENT_KIND[payment.kind], formatDate(payment.date), payment.mode].join(" · ")}</p>
          <PaymentNotes payment={payment} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-[3.25rem] sm:justify-end sm:pl-0">
        {files.map(({ path, label: name, saveAs }) => <DownloadButton key={path} path={path} name={`${name} of ${money(payment.amount)}`} saveAs={saveAs} label={files.length > 1 ? name : "Download"} />)}
        <Button size="sm" variant="soft" aria-label={`View details of ${money(payment.amount)} on ${formatDate(payment.date)}`} onClick={onOpen}>View Details</Button>
      </div>
    </li>
  );
}

export default function StudentPaymentsPage() {
  const [data, setData] = useState<StudentPaymentsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(async (run: LiveRun) => {
    try {
      const next = await readStudentPayments();
      if (run.isCurrent()) { setData(next); setFailed(false); }
    } catch {
      if (run.kind !== "background" && run.isCurrent()) setFailed(true);
    }
  }, []);
  const reload = useLiveData(load);

  if (!data)
    return <Card className="p-8 text-center text-sm text-ink-muted">{failed ? <>Your payments could not be loaded. <button type="button" className="font-medium text-brand" onClick={() => void reload()}>Try again</button></> : "Loading your payments…"}</Card>;

  const { registration, fullFee, receipt, refunds, payments } = data;
  // Found again after every refresh, so an open popup follows the payment's status.
  const opened = payments.find(({ id }) => id === openId);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-2xl font-semibold text-ink">Payments</h2><p className="mt-1 text-sm text-ink-secondary">What you have paid, what is being checked and what is left.</p></div>
        {receipt.isShown && (
          <div className="flex flex-wrap gap-2">
            {registration.remaining >= 1 && <Link href="/student-portal#payment" className="inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-hover"><CreditCard className="h-4 w-4" />Pay Now</Link>}
            <Button variant="secondary" icon={<Upload className="h-4 w-4" />} disabled={Boolean(receipt.blocked)} onClick={() => setIsSending(true)}>Remaining Fee Receipt</Button>
          </div>
        )}
      </div>
      {receipt.isShown && receipt.blocked && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{receipt.blocked}</p>}

      <div className={cn("grid gap-5", fullFee && "lg:grid-cols-2")}>
        <FeeCard title="Registration Fee" total={registration.limit} paid={registration.paid} pending={registration.pending} remaining={registration.remaining} excess={registration.excess} refunded={registration.refunded}>
          {registration.excess > 0 && <p className="mt-4 text-sm text-ink-secondary">You have paid {money(registration.excess)} more than the registration fee.{fullFee && " It is counted in your full fee."}</p>}
        </FeeCard>
        {fullFee && (
          <FeeCard title="Full Fee" total={fullFee.total} paid={fullFee.registration + fullFee.paid} concession={fullFee.concession} chequesPending={fullFee.chequesPending} remaining={fullFee.remaining} excess={fullFee.excess}>
            <p className="mt-4 text-sm text-ink-secondary">This includes your registration fee payments of {money(fullFee.registration)}.{fullFee.excess > 0 && ` You have paid ${money(fullFee.excess)} more than the full fee.`}</p>
          </FeeCard>
        )}
      </div>

      {refunds.length > 0 && (
        <Card>
          <h3 className="border-b border-borderline p-5 text-lg font-semibold text-ink">Extra Amount</h3>
          <ul className="divide-y divide-borderline">{refunds.map((refund) => <RefundRow key={refund.id} refund={refund} />)}</ul>
        </Card>
      )}

      <Card>
        <h3 className="border-b border-borderline p-5 text-lg font-semibold text-ink">All Payments and Receipts</h3>
        {payments.length ? <ul className="divide-y divide-borderline">{payments.map((payment) => <PaymentRow key={payment.id} payment={payment} onOpen={() => setOpenId(payment.id)} />)}</ul> : <p className="p-8 text-center text-sm text-ink-muted">No payments yet.</p>}
      </Card>
      {opened && <PaymentDetailsModal key={opened.id} payment={opened} onClose={() => setOpenId(null)} />}
      {isSending && <ReceiptModal remaining={registration.remaining} onClose={() => setIsSending(false)} onSent={reload} />}
    </div>
  );
}

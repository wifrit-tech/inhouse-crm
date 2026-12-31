"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { CreditCard, Download, Eye, Upload } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { money } from "@/features/payments/registration/registration-payment";
import { ReceiptModal } from "@/features/payments/student/ReceiptModal";
import { downloadPaymentFile, PAYMENT_STATUS, readStudentPayments, STUDENT_REFUND_STATUS, type StudentPayment, type StudentPaymentsData, type StudentRefund } from "@/features/payments/student/student-payments";
import { openBlob } from "@/lib/api-client";
import { cn, formatDate } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

type Figure = readonly [label: string, value: number, tone?: string];

function Summary({ title, figures, children }: { title: string; figures: Figure[]; children?: React.ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <h3 className="text-lg font-semibold text-ink">{title}</h3>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {figures.map(([label, value, tone]) => (
          <div key={label} className="rounded-xl bg-subtle p-3"><dt className="text-xs text-ink-secondary">{label}</dt><dd className={cn("mt-0.5 text-lg font-semibold tabular-nums text-ink", tone)}>{money(value)}</dd></div>
        ))}
      </dl>
      {children}
    </Card>
  );
}

function FileButtons({ path, name, saveAs }: { path: string; name: string; saveAs: string }) {
  const toast = useToast();
  const run = async (action: Promise<void>) => {
    try { await action; } catch (error) { toast.error("The file could not be opened", error instanceof Error ? error.message : "Please try again."); }
  };
  return (
    <>
      <Button size="sm" variant="secondary" aria-label={`View ${name}`} icon={<Eye className="h-3.5 w-3.5" />} onClick={() => void run(openBlob(path))}>View</Button>
      <Button size="sm" variant="secondary" aria-label={`Download ${name}`} icon={<Download className="h-3.5 w-3.5" />} onClick={() => void run(downloadPaymentFile(path, saveAs))}>Download</Button>
    </>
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

function PaymentRow({ payment }: { payment: StudentPayment }) {
  const { label, tone } = PAYMENT_STATUS[payment.status];
  const details = [formatDate(payment.date), payment.mode, payment.reference && `UTR / Ref. ${payment.reference}`, payment.receiptNo && `Receipt ${payment.receiptNo}`].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold tabular-nums text-ink">{money(payment.amount)}</span>
          <Badge tone={tone}>{label}</Badge>
          <span className="text-xs text-ink-muted">{payment.kind === "REGISTRATION" ? "Registration fee" : "Consultancy fee"}</span>
        </div>
        <p className="mt-1 break-words text-sm text-ink-secondary">{details.join(" · ")}</p>
        {payment.submittedAmount !== null && <p className="mt-1 text-sm text-ink-secondary">You entered {money(payment.submittedAmount)}. Accounts verified {money(payment.amount)}.</p>}
        {payment.isRepeat && <p className="mt-1 text-sm text-ink-secondary">This receipt is for a payment that is already in this list, so it is not counted again.</p>}
        {payment.reason && <p className="mt-1 break-words text-sm text-rose-700">Reason: {payment.reason}</p>}
      </div>
      {payment.files.length > 0 && (
        <ul className="space-y-2">
          {payment.files.map((path, index) => {
            const name = payment.files.length > 1 ? `File ${index + 1}` : "File";
            return (
              <li key={path} className="flex items-center gap-2">
                {payment.files.length > 1 && <span className="text-xs text-ink-muted">{name}</span>}
                <FileButtons path={path} name={`${name} of ${money(payment.amount)}`} saveAs={`Payment ${payment.receiptNo ?? payment.date.slice(0, 10)}${payment.files.length > 1 ? ` ${index + 1}` : ""}`} />
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

export default function StudentPaymentsPage() {
  const [data, setData] = useState<StudentPaymentsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [isSending, setIsSending] = useState(false);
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

      <Summary title="Registration Fee" figures={[["Total Fee", registration.limit], ["Paid", registration.paid, "text-emerald-700"], ["Pending", registration.pending, registration.pending ? "text-amber-700" : undefined], ["Remaining", registration.remaining], ["Excess", registration.excess], ...(registration.refunded > 0 ? [["Refunded", registration.refunded] as const] : [])]}>
        {registration.excess > 0 && <p className="mt-3 text-sm text-ink-secondary">You have paid {money(registration.excess)} more than the registration fee.{fullFee && " It is counted in your full fee below."}</p>}
      </Summary>
      {fullFee && (
        <Summary title="Full Fee" figures={[["Total Fee", fullFee.total], ["Paid", fullFee.registration + fullFee.paid, "text-emerald-700"], ["Cheques Not Cleared", fullFee.chequesPending], ["Concession", fullFee.concession], ["Remaining", fullFee.remaining], ...(fullFee.excess > 0 ? [["Excess", fullFee.excess] as const] : [])]}>
          <p className="mt-3 text-sm text-ink-secondary">This includes your registration fee payments of {money(fullFee.registration)}.</p>
        </Summary>
      )}

      {refunds.length > 0 && (
        <Card>
          <h3 className="border-b border-borderline p-5 text-lg font-semibold text-ink">Extra Amount</h3>
          <ul className="divide-y divide-borderline">{refunds.map((refund) => <RefundRow key={refund.id} refund={refund} />)}</ul>
        </Card>
      )}

      <Card>
        <h3 className="border-b border-borderline p-5 text-lg font-semibold text-ink">All Payments and Receipts</h3>
        {payments.length ? <ul className="divide-y divide-borderline">{payments.map((payment) => <PaymentRow key={payment.id} payment={payment} />)}</ul> : <p className="p-8 text-center text-sm text-ink-muted">No payments yet.</p>}
      </Card>
      {isSending && <ReceiptModal remaining={registration.remaining} onClose={() => setIsSending(false)} onSent={reload} />}
    </div>
  );
}

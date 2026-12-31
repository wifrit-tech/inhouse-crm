"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText, momentDay } from "@/features/batches/types";
import { ProofViewer } from "@/features/payments/ProofViewer";
import { money } from "@/features/payments/registration/registration-payment";
import { PAYMENT_STATUS } from "@/features/payments/student/student-payments";
import { ApiError, unwrapData } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import { RECEIPT_STATUS, receiptsApi, type ReceiptDecision, type ReceiptDetail } from "./receipts";

const warningBox = "rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800";
const AMOUNT = /^\d{1,8}(\.\d{1,2})?$/;
/** Without the rounding errors of decimal fractions. */
const inPaise = (value: number) => Math.round(value * 100);

function Facts({ items }: { items: Array<readonly [string, React.ReactNode]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-borderline bg-slate-50/70 p-3.5 text-sm">
      {items.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-ink-muted">{label}</dt><dd className="break-words font-medium text-ink">{value}</dd></div>)}
    </dl>
  );
}

/** Shows one receipt beside the student's other payments, and takes the decision of staff who may decide. */
export function ReceiptReviewModal({ receiptId, onClose, onChanged }: { receiptId: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);
  const [failed, setFailed] = useState("");
  const [decision, setDecision] = useState<ReceiptDecision["decision"]>("VERIFIED");
  const [amount, setAmount] = useState("");
  const [utr, setUtr] = useState("");
  const [reason, setReason] = useState("");
  const [moneyArrived, setMoneyArrived] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);

  const load = useCallback(async () => unwrapData<ReceiptDetail>(await receiptsApi.detail(receiptId)), [receiptId]);
  useEffect(() => {
    let closed = false;
    load().then(
      (data) => {
        if (closed) return;
        setReceipt(data);
        setAmount(String(data.amount));
        setUtr(data.utr ?? "");
        if (data.recordedAs) setDecision("RECORDED");
      },
      (error) => { if (!closed) setFailed(errorText(error)); },
    );
    return () => { closed = true; };
  }, [load]);

  if (!receipt)
    return <Modal open title="Student Receipt" onClose={onClose}><p className="py-10 text-center text-sm text-ink-muted">{failed || "Loading the receipt…"}</p></Modal>;

  const { registration, fullFee, openAmount, recordedAs, canDecide, otherPayments } = receipt;
  const value = AMOUNT.test(amount.trim()) ? Number(amount) : 0;
  const isVerifying = decision === "VERIFIED";
  const above = isVerifying ? Math.max(0, inPaise(value) - inPaise(openAmount ?? 0)) / 100 : 0;
  const differs = isVerifying && value > 0 && inPaise(value) !== inPaise(receipt.amount);
  const needsReason = decision === "REJECTED" || above > 0 || differs;
  const dueAfter = fullFee && (inPaise(fullFee.due) - inPaise(value)) / 100;
  const errors = {
    amount: isVerifying && !(value > 0) ? "Enter the received amount, with at most two decimals." : undefined,
    utr: isVerifying && !utr.trim() ? "Enter the UTR." : undefined,
    reason: needsReason && !reason.trim() ? (decision === "REJECTED" ? "Write why it is rejected. The student sees this." : "Write a remark.") : undefined,
    moneyArrived: above > 0 && !moneyArrived ? "Check the bank statement and tick this box." : undefined,
  };
  const shown = (error: string | undefined) => (submitted ? error : undefined);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (sending.current || Object.values(errors).some(Boolean)) return;
    sending.current = true;
    setBusy(true);
    try {
      await receiptsApi.decide(receipt.id, decision === "VERIFIED"
        ? { decision, amountPaid: amount.trim(), utr: utr.trim(), moneyArrived: above > 0 && moneyArrived, ...(reason.trim() ? { reason: reason.trim() } : {}) }
        : decision === "REJECTED" ? { decision, reason: reason.trim() } : { decision });
      toast.success(decision === "VERIFIED" ? "Receipt verified" : decision === "REJECTED" ? "Receipt rejected" : "Receipt closed, no money added");
      onChanged();
      onClose();
    } catch (error) {
      toast.error("The receipt was not saved", errorText(error));
      // Something changed while the window was open, so show the present amounts.
      if (error instanceof ApiError && error.status === 409) {
        onChanged();
        await load().then(setReceipt, () => undefined);
      }
      sending.current = false;
      setBusy(false);
    }
  };

  const choices: Array<[ReceiptDecision["decision"], string]> = [...(recordedAs ? [["RECORDED", "Already recorded"] as [ReceiptDecision["decision"], string]] : [["VERIFIED", "Verify"] as [ReceiptDecision["decision"], string]]), ["REJECTED", "Reject"]];
  return (
    <Modal
      open
      size="xl"
      title={`Receipt of ${receipt.fullName}`}
      subtitle={`${receipt.registrationId} · sent on ${formatDateTime(receipt.submittedAt)}`}
      onClose={onClose}
      footer={canDecide
        ? <><Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" form="student-receipt-form" variant={decision === "REJECTED" ? "danger" : "primary"} loading={busy}>{decision === "VERIFIED" ? "Verify Receipt" : decision === "REJECTED" ? "Reject Receipt" : "Close Receipt"}</Button></>
        : <Button variant="secondary" onClick={onClose}>Close</Button>}
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <ProofViewer path={receiptsApi.filePath(receipt.id)} />
          <section>
            <h3 className="text-sm font-semibold text-ink">Other payments of this student</h3>
            {otherPayments.length ? (
              <ul className="mt-2 max-h-56 divide-y divide-borderline overflow-y-auto rounded-xl border border-borderline">
                {otherPayments.map((payment) => (
                  <li key={payment.id} className="flex items-start justify-between gap-3 p-2.5 text-xs">
                    <span className="min-w-0 break-words text-ink-secondary"><strong className="text-ink">{money(payment.amount)}</strong> · {momentDay(payment.date)} · {payment.mode}{payment.receiptNo && ` · ${payment.receiptNo}`}{payment.reference && ` · ${payment.reference}`}</span>
                    <Badge tone={PAYMENT_STATUS[payment.status].tone}>{payment.isRepeat ? "Already recorded" : PAYMENT_STATUS[payment.status].label}</Badge>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1 text-sm text-ink-muted">None.</p>}
          </section>
        </div>

        <div className="space-y-4">
          <Facts items={[
            ["Amount entered", money(receipt.amount)], ["UTR", receipt.utr ?? "—"], ["Paid on", calendarDay(receipt.paidOn)], ["Paid to", receipt.paidTo ?? "Not given"],
            ["Registration fee paid", `${money(registration.paid)} of ${money(registration.limit)}`], ["Full fee due now", fullFee ? money(fullFee.due) : "Full fee not added"],
          ]} />
          {receipt.isCancelled && <p className={warningBox}>This student&apos;s registration is cancelled. The receipt cannot be verified, only rejected.</p>}
          {receipt.utrWarning && <p role="status" className={warningBox}>{receipt.utrWarning}</p>}

          {!canDecide && (receipt.status === "PENDING"
            ? <p className="rounded-lg bg-subtle p-3 text-sm text-ink-secondary">You can view this receipt. Accounts, or an employee with the Verify Student Receipts permission, verifies or rejects it.</p>
            : <Facts items={[["Status", <Badge key="status" tone={RECEIPT_STATUS[receipt.status].tone}>{RECEIPT_STATUS[receipt.status].label}</Badge>], ["Amount verified", receipt.verifiedAmount === null ? "—" : money(receipt.verifiedAmount)], ["Checked by", receipt.decidedBy ?? "—"], ["Checked on", receipt.decidedAt ? formatDateTime(receipt.decidedAt) : "—"], ["Remark", receipt.reason || "—"]]} />)}

          {canDecide && (
            <form id="student-receipt-form" noValidate onSubmit={save} className="space-y-4">
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-1.5 text-xs font-medium text-ink">Decision</legend>
                {choices.map(([key, label]) => <Button key={key} type="button" size="sm" variant={decision === key ? "primary" : "secondary"} aria-pressed={decision === key} onClick={() => { setDecision(key); setSubmitted(false); }}>{label}</Button>)}
              </fieldset>
              {decision === "RECORDED" && <p className={warningBox}>Accounts already entered this money as {recordedAs}, with the same UTR and amount. Closing the receipt adds no money, and the student sees it as verified.</p>}
              {isVerifying && (
                <>
                  <Input label="Received Amount (₹) *" aria-label="Received amount" inputMode="decimal" value={amount} error={shown(errors.amount)} onChange={(event) => setAmount(event.target.value)} />
                  <Input label="UTR *" aria-label="UTR" maxLength={100} value={utr} error={shown(errors.utr)} onChange={(event) => setUtr(event.target.value)} />
                  {above > 0 && (
                    <div className={warningBox}>
                      <p className="font-semibold">This is {money(above)} above the registration fee of {money(registration.limit)}.</p>
                      <p className="mt-1">It may not be new money. Compare it with the other payments and the bank statement.{dueAfter !== null && ` After verifying, ${dueAfter >= 0 ? `${money(dueAfter)} of the full fee is due` : `the student has paid ${money(-dueAfter)} more than the full fee`}.`}</p>
                      <label className="mt-2 flex items-start gap-2 font-medium">
                        <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={moneyArrived} onChange={(event) => setMoneyArrived(event.target.checked)} />
                        I checked the bank statement and this money arrived.
                      </label>
                      {shown(errors.moneyArrived) && <p className="mt-1 text-xs text-rose-600">{errors.moneyArrived}</p>}
                    </div>
                  )}
                </>
              )}
              {decision !== "RECORDED" && (
                <Textarea
                  label={decision === "REJECTED" ? "Reason *" : needsReason ? "Remark *" : "Remark"}
                  aria-label={decision === "REJECTED" ? "Reason" : "Remark"}
                  maxLength={500}
                  value={reason}
                  error={shown(errors.reason)}
                  hint={decision === "REJECTED" ? "The student sees this reason and can send the receipt again." : differs ? "Say why the amount is different. Only staff see it." : "Only staff see it."}
                  onChange={(event) => setReason(event.target.value)}
                />
              )}
            </form>
          )}
        </div>
      </div>
    </Modal>
  );
}

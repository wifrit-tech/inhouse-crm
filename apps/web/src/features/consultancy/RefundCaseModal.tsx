"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Eye } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText, momentDay } from "@/features/batches/types";
import { money } from "@/features/payments/registration/registration-payment";
import { ApiError, openBlob, unwrapData } from "@/lib/api-client";
import { cn, formatDateTime } from "@/lib/cn";
import { REFUND_STATUS, refundsApi, type RefundCase, type RefundDecision } from "./refunds";

const FORM_ID = "refund-form";
const MAX_BYTES = 2 * 1024 * 1024;
const AMOUNT = /^\d{1,8}(\.\d{1,2})?$/;
const inPaise = (value: number) => Math.round(value * 100);
const indiaToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const warningBox = "rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800";
const due = (value: number | null) => (value === null ? "Full fee not added" : value < 0 ? `${money(-value)} above the fee` : money(value));

function Facts({ refund }: { refund: RefundCase }) {
  const { current } = refund, facts = [
    ["Total fee", refund.totalFee === null ? "Not added" : money(refund.totalFee)],
    ["Registration paid", `${money(refund.received)} of ${money(refund.registration.limit)}`],
    ...(refund.registration.refunded > 0 ? [["Already refunded", money(refund.registration.refunded)]] : []),
    ["Extra amount", current ? money(current.amount) : "Nothing left"],
    ["Due now", due(refund.dueNow)],
    ...(current ? [["Due after a refund", due(current.dueAfterRefund)]] : []),
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-borderline bg-slate-50/70 p-3.5 text-sm sm:grid-cols-3">
      {facts.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-ink-muted">{label}</dt><dd className="break-words font-semibold tabular-nums text-ink">{value}</dd></div>)}
    </dl>
  );
}

function Step({ row, onOpen }: { row: RefundDecision; onOpen: () => void }) {
  const isRefund = row.decision === "REFUND";
  return (
    <li className={cn("space-y-1 p-3 text-xs text-ink-secondary", row.replacedAt && "bg-subtle")}>
      <p className="break-words"><strong className="text-ink">{isRefund ? "Refund" : "Keep/Adjust"} {money(row.extraAmount)}</strong> · {row.decidedBy}, {formatDateTime(row.decidedAt)}{row.replacedAt && <span className="text-rose-700"> · changed on {momentDay(row.replacedAt)}</span>}</p>
      <p className="break-words">Remark: {row.remark}</p>
      {row.recordedAt && (
        <>
          <p className="break-words"><strong className="text-ink">{isRefund ? `${money(row.amount ?? 0)} refunded` : "Note added"}</strong> · {row.recordedBy ?? "—"}, {formatDateTime(row.recordedAt)}{isRefund && ` · paid on ${calendarDay(row.paidOn)} · UTR ${row.utr}`}</p>
          <p className="break-words">Note: {row.note}</p>
          {isRefund && <Button size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" />} aria-label={`View the proof of the refund of ${money(row.amount ?? 0)}`} onClick={onOpen}>Refund Proof</Button>}
        </>
      )}
    </li>
  );
}

/** One student's extra amount: where it came from, the Admin's decision and the record of Accounts. */
export function RefundCaseModal({ studentId, onClose, onChanged }: { studentId: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [refund, setRefund] = useState<RefundCase | null>(null);
  const [failed, setFailed] = useState("");
  const [decision, setDecision] = useState<RefundDecision["decision"] | "">("");
  /** The Admin is looking at what will be due after the refund. */
  const [confirming, setConfirming] = useState(false);
  /** The remark of the Admin or the note of Accounts. */
  const [words, setWords] = useState("");
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [utr, setUtr] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);

  const load = useCallback(async () => {
    const next = unwrapData<RefundCase>(await refundsApi.read(studentId));
    setRefund(next);
    if (next.canRecord && next.current) setAmount(String(next.current.amount));
  }, [studentId]);
  useEffect(() => {
    load().catch((error) => setFailed(errorText(error)));
  }, [load]);

  if (!refund)
    return <Modal open title="Extra Amount" onClose={onClose}><p className="py-10 text-center text-sm text-ink-muted">{failed || "Loading the extra amount…"}</p></Modal>;

  const { current, canDecide, canRecord, payments, history } = refund;
  const isPaying = canRecord && current?.status === "APPROVED";
  const value = AMOUNT.test(amount.trim()) ? Number(amount) : 0;
  const errors = {
    decision: canDecide && !decision ? "Choose what happens to the extra amount." : undefined,
    words: words.trim() ? undefined : canDecide ? "Write a remark." : "Write a note.",
    amount: !isPaying ? undefined : value <= 0 ? "Enter the refunded amount, with at most two decimals." : inPaise(value) > inPaise(current!.amount) ? `It cannot be more than ${money(current!.amount)}.` : undefined,
    paidOn: !isPaying ? undefined : !paidOn ? "Choose the date of the refund." : paidOn > indiaToday() ? "The date cannot be in the future." : undefined,
    utr: isPaying && !utr.trim() ? "Enter the UTR of the refund." : undefined,
    file: !isPaying ? undefined : !file ? "Add the proof of the refund." : !/\.(pdf|jpe?g|png)$/i.test(file.name) ? "Choose a PDF, JPG or PNG file." : file.size > MAX_BYTES ? "The file must be 2 MB or smaller." : undefined,
  };
  const shown: Partial<typeof errors> = submitted ? errors : {};
  const view = (path: string) => void openBlob(path).catch((error) => toast.error("The file could not be opened", errorText(error)));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (sending.current || Object.values(errors).some(Boolean)) return;
    if (canDecide && decision === "REFUND" && !confirming) return setConfirming(true);
    sending.current = true;
    setBusy(true);
    try {
      if (canDecide && decision) await refundsApi.decide(studentId, { decision, remark: words.trim(), amount: String(refund.unsettled), currentDecisionId: current?.id ?? null, confirmed: confirming });
      else if (isPaying) await refundsApi.recordPaid(current!.id!, { amount: amount.trim(), paidOn, utr: utr.trim(), note: words.trim(), file: file! });
      else await refundsApi.recordKept(current!.id!, words.trim());
      toast.success(canDecide ? "Decision saved" : isPaying ? "Refund recorded" : "Note saved");
      onChanged();
      onClose();
    } catch (error) {
      toast.error("Nothing was saved", errorText(error));
      setConfirming(false);
      // Something changed while the window was open, so show the present amounts.
      if (error instanceof ApiError && error.status === 409) {
        onChanged();
        await load().catch(() => undefined);
      }
      sending.current = false;
      setBusy(false);
    }
  };

  const canSave = canDecide || canRecord;
  const saveLabel = confirming ? "Yes, Approve Refund" : canDecide ? "Save Decision" : isPaying ? "Record Refund" : "Save Note";
  return (
    <Modal
      open
      size="xl"
      title={`Extra amount of ${refund.fullName}`}
      subtitle={refund.registrationId}
      onClose={onClose}
      footer={canSave
        ? <><Button variant="secondary" disabled={busy} onClick={confirming ? () => setConfirming(false) : onClose}>{confirming ? "Go Back" : "Cancel"}</Button><Button type="submit" form={FORM_ID} variant={confirming ? "danger" : "primary"} loading={busy}>{saveLabel}</Button></>
        : <Button variant="secondary" onClick={onClose}>Close</Button>}
    >
      <div className="space-y-4">
        {current && <div className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={REFUND_STATUS[current.status].tone}>{REFUND_STATUS[current.status].label}</Badge>{current.notePending && <span className="text-ink-secondary">Accounts note pending</span>}</div>}
        <Facts refund={refund} />
        {current?.addedSince != null && <p className={warningBox}>{money(current.addedSince)} more arrived after this decision. {canDecide ? "A new decision covers the whole extra amount." : "The Organization Admin decides about it separately."}</p>}
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-4">
            <section>
              <h3 className="text-sm font-semibold text-ink">Registration payments</h3>
              <ul className="mt-2 max-h-56 divide-y divide-borderline overflow-y-auto rounded-xl border border-borderline">
                {payments.map((payment) => (
                  <li key={payment.id} className="flex items-start justify-between gap-3 p-3 text-xs">
                    <span className="min-w-0 break-words text-ink-secondary"><strong className="text-ink">{money(payment.amount)}</strong> · {momentDay(payment.date)} · {payment.mode}{payment.reference && ` · ${payment.reference}`}</span>
                    {payment.hasFile
                      ? <Button size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" />} aria-label={`View the proof of ${money(payment.amount)}`} onClick={() => view(refundsApi.paymentFilePath(studentId, payment.id))}>Proof</Button>
                      : <span className="shrink-0 text-ink-muted">No file</span>}
                  </li>
                ))}
              </ul>
            </section>
            {history.length > 0 && (
              <section>
                <h3 className="text-sm font-semibold text-ink">History</h3>
                <ul className="mt-2 max-h-72 divide-y divide-borderline overflow-y-auto rounded-xl border border-borderline">
                  {history.map((row) => <Step key={row.id} row={row} onOpen={() => view(refundsApi.proofPath(row.id))} />)}
                </ul>
              </section>
            )}
          </div>

          {!canSave ? (
            <p className="h-fit rounded-lg bg-subtle p-3 text-sm text-ink-secondary">{current ? "The Organization Admin decides about this amount. Accounts can record it after that." : "Everything about this extra amount is finished."}</p>
          ) : confirming ? (
            <form id={FORM_ID} noValidate onSubmit={save} role="alert" className={cn(warningBox, "h-fit space-y-2")}>
              <p className="font-semibold">Approve a refund of {money(refund.unsettled)}?</p>
              {refund.dueNow === null
                ? <p>The full fee of this student is not added yet, so the amount due cannot be shown.</p>
                : <dl className="grid grid-cols-2 gap-2"><div><dt className="text-xs">Due now</dt><dd className="text-lg font-semibold tabular-nums">{due(refund.dueNow)}</dd></div><div><dt className="text-xs">Due after the refund</dt><dd className="text-lg font-semibold tabular-nums">{due(refund.dueAfterRefund)}</dd></div></dl>}
              <p>No money is sent now. Accounts pays it and records it. You can change the decision until then.</p>
            </form>
          ) : (
            <form id={FORM_ID} noValidate onSubmit={save} className="space-y-4">
              {canDecide && (
                <fieldset>
                  <legend className="mb-1.5 text-xs font-medium text-ink">{history.some(({ id }) => id === current?.id) ? "Change the decision" : `What happens to ${money(refund.unsettled)}?`}</legend>
                  <div className="flex flex-wrap gap-2">
                    {([["REFUND", "Refund"], ["KEEP", "Keep/Adjust"]] as const).map(([key, label]) => <Button key={key} type="button" size="sm" variant={decision === key ? "primary" : "secondary"} aria-pressed={decision === key} onClick={() => setDecision(key)}>{label}</Button>)}
                  </div>
                  {decision && <p className="mt-2 text-xs text-ink-secondary">{decision === "REFUND" ? "Accounts pays the money back and records it. The amount due goes up." : "The money stays in the full fee. The amount due does not change."}</p>}
                  {shown.decision && <p className="mt-1 text-xs text-rose-600">{shown.decision}</p>}
                </fieldset>
              )}
              {isPaying && (
                <>
                  <p className="text-xs text-ink-secondary">First pay the refund from your bank. A recorded refund cannot be changed.</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input label="Refunded Amount (₹) *" aria-label="Refunded amount" inputMode="decimal" value={amount} error={shown.amount} onChange={(event) => setAmount(event.target.value)} />
                    <Input label="Refund Date *" aria-label="Refund date" type="date" max={indiaToday()} value={paidOn} error={shown.paidOn} onChange={(event) => setPaidOn(event.target.value)} />
                  </div>
                  <Input label="UTR of the Refund *" aria-label="UTR of the refund" maxLength={100} value={utr} error={shown.utr} onChange={(event) => setUtr(event.target.value)} />
                  <Field label="Refund Proof" required error={shown.file} hint="PDF, JPG or PNG, up to 2 MB. The student can see it.">
                    <input type="file" aria-label="Refund proof" accept=".pdf,.jpg,.jpeg,.png" className="block w-full text-xs" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                  </Field>
                </>
              )}
              <Textarea label={canDecide ? "Remark *" : "Note *"} aria-label={canDecide ? "Remark" : "Note"} maxLength={500} value={words} error={shown.words} hint="Only staff see it." onChange={(event) => setWords(event.target.value)} />
            </form>
          )}
        </div>
      </div>
    </Modal>
  );
}

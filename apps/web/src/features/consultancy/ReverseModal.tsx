"use client";

import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText } from "@/features/batches/types";
import { ApiError } from "@/lib/api-client";
import { consultancyApi, rupees, type StatementLine } from "./types";

/** Reverses a wrong payment or concession, with a reason. */
export function ReverseModal({ studentId, line, onClose, onDone }: {
  studentId: string;
  line: StatementLine;
  onClose: () => void;
  /** The entry was reversed, or the statement on the screen is out of date. */
  onDone: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);
  // One ID per opened form, so a repeated submission is saved only once.
  const [requestId] = useState(() => crypto.randomUUID());
  const isPayment = line.type === "PAYMENT", isPendingCheque = line.cheque?.status === "PENDING";
  const name = isPayment ? `payment ${line.transNo}` : "concession";

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (sending.current || !reason.trim()) return;
    sending.current = true;
    setBusy(true);
    try {
      await consultancyApi.reverse(studentId, line.id, { reason: reason.trim(), requestId });
      toast.success(isPayment ? "Payment reversed" : "Concession reversed");
      onDone();
    } catch (error) {
      toast.error("The entry was not reversed", errorText(error));
      if (error instanceof ApiError && error.status === 409) onDone();
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={`Reverse ${name}`}
      subtitle={`${rupees(line.amount)} · ${calendarDay(line.date)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="consultancy-reverse-form" variant="danger" loading={busy}>Reverse Entry</Button>
        </>
      }
    >
      <form id="consultancy-reverse-form" noValidate onSubmit={save} className="space-y-4">
        <p className="text-sm text-ink-secondary">
          {isPendingCheque ? "This cheque is not cleared, so the dues do not change." : `${rupees(line.amount)} will be due again.`} The entry stays on the statement and a reversal line is added. This cannot be undone.
          {isPayment && (line.utr || line.cheque || line.card) && " Its UTR, cheque or approval number can then be used for the corrected payment."}
        </p>
        {line.concession && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            A concession of {rupees(line.concession)} was given with this payment. It stays. Reverse it separately if it is wrong too.
          </p>
        )}
        <Textarea
          label="Reason *"
          aria-label="Reason"
          autoFocus
          maxLength={500}
          value={reason}
          error={submitted && !reason.trim() ? "Write a reason." : undefined}
          hint="Shown on the statement."
          onChange={(event) => setReason(event.target.value)}
        />
      </form>
    </Modal>
  );
}

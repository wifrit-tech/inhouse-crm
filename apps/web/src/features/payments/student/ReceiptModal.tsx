"use client";

import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { money } from "../registration/registration-payment";
import { sendReceipt } from "./student-payments";

const MAX_BYTES = 2 * 1024 * 1024;
const FORM_ID = "remaining-fee-receipt";
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** For money the student paid without the Payment section. Show it only while it is open, so it always starts empty. */
export function ReceiptModal({ remaining, onClose, onSent }: { remaining: number; onClose: () => void; onSent: () => Promise<unknown> }) {
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [utr, setUtr] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [file, setFile] = useState<File | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);
  const value = Number(amount);
  const problems = {
    amount: !/^\d+(\.\d{1,2})?$/.test(amount.trim()) || value <= 0 ? "Enter the amount on the receipt." : value > remaining ? `You can send up to ${money(remaining)}.` : undefined,
    utr: utr.trim() ? undefined : "Enter the UTR or transaction number.",
    paidOn: !paidOn ? "Choose the payment date." : paidOn > today() ? "The payment date cannot be in the future." : undefined,
    file: !file ? "Add a screenshot or receipt." : !/\.(pdf|jpe?g|png)$/i.test(file.name) ? "Choose a PDF, JPG or PNG file." : file.size > MAX_BYTES ? "The file must be 2 MB or smaller." : undefined,
  };
  const shown: Partial<typeof problems> = submitted ? problems : {};

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (sending.current || !file || Object.values(problems).some(Boolean)) return;
    sending.current = true;
    setBusy(true);
    setProblem("");
    try {
      await sendReceipt({ file, amount: amount.trim(), utr: utr.trim(), paidOn });
      toast.success("Receipt sent", "It counts as paid after the Accounts team verifies it.");
      await onSent();
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The receipt was not sent. Please try again.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Remaining Fee Receipt"
      subtitle={`For money you already paid by bank or UPI. Up to ${money(remaining)} is left.`}
      size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form={FORM_ID} loading={busy}>Send Receipt</Button></>}
    >
      <form id={FORM_ID} noValidate onSubmit={send} className="space-y-3">
        <Input label="Amount Paid (₹)" aria-label="Amount Paid" inputMode="decimal" required maxLength={8} value={amount} error={shown.amount} onChange={(event) => setAmount(event.target.value)} />
        <Input label="UTR / Transaction No" aria-label="UTR / Transaction No" required maxLength={100} value={utr} error={shown.utr} onChange={(event) => setUtr(event.target.value)} />
        <Input label="Payment Date" aria-label="Payment Date" type="date" required max={today()} value={paidOn} error={shown.paidOn} onChange={(event) => setPaidOn(event.target.value)} />
        <Field label="Screenshot or Receipt" required error={shown.file} hint="PDF, JPG or PNG, up to 2 MB.">
          <input type="file" aria-label="Screenshot or Receipt" accept=".pdf,.jpg,.jpeg,.png" className="block w-full text-xs" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </Field>
        {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{problem}</p>}
      </form>
    </Modal>
  );
}

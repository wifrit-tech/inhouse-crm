"use client";

import React, { useRef, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { PrivateImage } from "./PrivateImage";
import { money, registrationApi, type RegistrationAttempt, type RegistrationPaymentData } from "./registration-payment";

const MAX_BYTES = 2 * 1024 * 1024;
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** Where to transfer the money. */
export function BankDetails({ attempt }: { attempt: RegistrationAttempt }) {
  const toast = useToast();
  const bank = attempt.bank!;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Copied");
    } catch {
      toast.error("Could not copy", "Select the text and copy it yourself.");
    }
  };
  const rows = ([["Account Holder", bank.holder], ["Bank", bank.bankName], ["Account No", bank.accountNumber], ["IFSC", bank.ifsc], ["UPI ID", bank.upiId]] as const)
    .flatMap(([label, value]) => (value ? [[label, value] as const] : []));
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-borderline bg-brand-soft/40 p-4 sm:flex-row sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">Send exactly {money(attempt.amount)} to this account</p>
        <dl className="mt-3 space-y-2 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center gap-2">
              <dt className="w-28 shrink-0 text-ink-secondary">{label}</dt>
              <dd className="min-w-0 break-all font-medium text-ink">{value}</dd>
              <button type="button" aria-label={`Copy ${label}`} onClick={() => void copy(value)} className="rounded p-1 text-ink-muted hover:text-brand"><Copy className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </dl>
      </div>
      {bank.hasQr && <PrivateImage path={registrationApi.qrPath(attempt.id)} alt="QR code for this payment" className="h-44 w-44 shrink-0 rounded-lg border border-borderline bg-white object-contain p-1" />}
    </div>
  );
}

/** The UTR and receipt of a transfer. Accounts then checks them. */
export function ProofForm({ attempt, onSent }: { attempt: RegistrationAttempt; onSent: (data: RegistrationPaymentData) => void }) {
  const toast = useToast();
  const [utr, setUtr] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [file, setFile] = useState<File | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);
  const problems = {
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
    try {
      onSent(await registrationApi.sendProof(attempt.id, { file, utr: utr.trim(), paidOn }));
      toast.success("Payment details sent", "The Accounts team will check them.");
    } catch (error) {
      toast.error("The details were not sent", error instanceof Error ? error.message : "Please try again.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={send} className="space-y-3 rounded-xl border border-borderline p-4">
      <p className="text-sm font-semibold text-ink">After paying, send the details of {money(attempt.amount)}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="UTR / Transaction No" aria-label="UTR / Transaction No" required maxLength={100} value={utr} error={shown.utr} onChange={(event) => setUtr(event.target.value)} />
        <Input label="Payment Date" aria-label="Payment Date" type="date" required max={today()} value={paidOn} error={shown.paidOn} onChange={(event) => setPaidOn(event.target.value)} />
        <Field label="Screenshot or Receipt" required error={shown.file} hint="PDF, JPG or PNG, up to 2 MB.">
          <input type="file" aria-label="Screenshot or Receipt" accept=".pdf,.jpg,.jpeg,.png" className="block w-full text-xs" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </Field>
      </div>
      <Button type="submit" loading={busy}>Send to Accounts</Button>
    </form>
  );
}

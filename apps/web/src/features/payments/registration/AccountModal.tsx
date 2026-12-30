"use client";

import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { unwrapData } from "@/lib/api-client";
import { PrivateImage } from "./PrivateImage";
import { receivingApi, type ReceivingAccount } from "./registration-payment";

const MAX_QR_BYTES = 1024 * 1024;
const FIELDS = [
  ["name", "Account Name (students see it)", 120],
  ["accountHolder", "Account Holder", 120],
  ["bankName", "Bank", 120],
  ["accountNumber", "Account Number", 40],
  ["ifsc", "IFSC Code", 11],
  ["upiId", "UPI ID", 120],
] as const;

/** Adds or changes one account. The Razorpay account has only a daily limit and a switch. */
export function AccountModal({ account, onClose, onSaved }: { account: ReceivingAccount | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const isRazorpay = account?.kind === "RAZORPAY";
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map(([key]) => [key, account?.[key] ?? ""])));
  const [dailyLimit, setDailyLimit] = useState(account?.dailyLimit?.toString() ?? "");
  const [isActive, setIsActive] = useState(account?.isActive ?? true);
  const [qr, setQr] = useState<File | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(dailyLimit.trim()) || Number(dailyLimit) < 1) return setProblem("Enter a daily limit of at least ₹1.");
    if (qr && (qr.size > MAX_QR_BYTES || !/\.(jpe?g|png)$/i.test(qr.name))) return setProblem("The QR code must be a JPG or PNG image of up to 1 MB.");
    sending.current = true;
    setBusy(true);
    setProblem("");
    const settings = { dailyLimit: Number(dailyLimit), isActive };
    let id = account?.id;
    try {
      if (isRazorpay) await receivingApi.change(account.id, settings);
      else if (id) await receivingApi.change(id, { ...values, ...settings });
      else id = unwrapData<ReceivingAccount>(await receivingApi.add({ ...values, ...settings })).id;
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
      sending.current = false;
      setBusy(false);
      return;
    }
    // The account is saved already, so a failed upload must not add it a second time.
    if (qr && id) await receivingApi.saveQr(id, qr).catch((error: unknown) => toast.error("The account was saved, but not its QR code", error instanceof Error ? error.message : "Edit the account and try again."));
    toast.success("Account saved");
    onSaved();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={account ? `Edit ${account.name}` : "Add Bank or UPI Account"}
      subtitle={isRazorpay ? "Students pay inside the portal. Razorpay confirms the payment." : "Students transfer the money and send the UTR. Accounts verifies it."}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="receiving-account-form" loading={busy}>Save Account</Button>
        </>
      }
    >
      <form id="receiving-account-form" noValidate onSubmit={save} className="space-y-4">
        {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{problem}</p>}
        {!isRazorpay && (
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map(([key, label, max]) => (
              <Input key={key} label={label} aria-label={label} required={key === "name"} maxLength={max} value={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
            ))}
          </div>
        )}
        {!isRazorpay && <p className="text-xs text-ink-secondary">Give a UPI ID, or an account number with its IFSC code. Both are fine too.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Daily Limit (₹)" aria-label="Daily Limit" required inputMode="decimal" maxLength={11} value={dailyLimit} hint="Pending payments count too. It starts again every day in India." onChange={(event) => setDailyLimit(event.target.value)} />
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} className="h-4 w-4 accent-indigo-600" />On: students can pay into it</label>
        </div>
        {!isRazorpay && (
          <Field label="QR Code" hint="JPG or PNG, up to 1 MB. A new image replaces the old one.">
            {account?.hasQr && !qr && <PrivateImage path={receivingApi.qrPath(account.id)} alt={`QR code of ${account.name}`} className="h-32 w-32 rounded-lg border border-borderline object-contain p-1" />}
            <input type="file" aria-label="QR Code" accept=".jpg,.jpeg,.png" className="block w-full text-xs" onChange={(event) => setQr(event.target.files?.[0] ?? null)} />
          </Field>
        )}
      </form>
    </Modal>
  );
}

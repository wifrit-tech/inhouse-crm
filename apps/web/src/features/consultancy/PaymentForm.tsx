"use client";

import React, { useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Field, Input, Select, Textarea } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { ApiError, unwrapData } from "@/lib/api-client";
import { consultancyApi, PAYMENT_MODES, rupees, type PaymentFormData, type SavedPayment } from "./types";

const MAX_FILES = 5, MAX_BYTES = 200 * 1024;
const TOO_LARGE = "Each file must be 200 KB or smaller";
const paise = (value: string) => Math.round(Number(value) * 100);

/** Refuses what the server would refuse too, so the user sees it beside the field. */
const findProblems = (values: { paidOn: string; amount: string; ledgerId: string; mode: string; utr: string }, data: PaymentFormData) => {
  const amount = values.amount.trim(), dues = data.fee.dues ?? "0";
  return {
    paidOn: !values.paidOn ? "Choose the payment date." : values.paidOn > data.today ? "The payment date cannot be in the future." : undefined,
    amount: !/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 ? "Enter an amount above zero, with at most 2 decimals."
      : paise(amount) > paise(dues) ? `This is more than the dues of ${rupees(dues)}.` : undefined,
    ledgerId: data.ledgers.some(({ id }) => id === values.ledgerId) ? undefined
      : data.ledgers.length ? "Choose a ledger." : "There is no active ledger. Add one in Manage Ledgers on the Fees Receivable page.",
    mode: values.mode ? undefined : "Choose the payment mode.",
    utr: values.mode && values.mode !== "CASH" && !values.utr.trim() ? "Enter the UTR number." : undefined,
  };
};

/** The Fee Collection form. The parent mounts it again for another payment, which also creates a new request ID. */
export function PaymentForm({ studentId, data, canGiveConcession, onCancel, onSaved, onStale }: {
  studentId: string;
  data: PaymentFormData;
  canGiveConcession: boolean;
  onCancel: () => void;
  onSaved: (payment: SavedPayment) => void;
  /** The dues or ledgers on the screen are out of date. */
  onStale: () => void;
}) {
  const toast = useToast();
  const [values, setValues] = useState({ paidOn: data.today, amount: "", ledgerId: "", mode: "", utr: "", narration: "" });
  const [restAsConcession, setRestAsConcession] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fileProblem, setFileProblem] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);
  // One ID per opened form, so a repeated submission is saved only once.
  const [requestId] = useState(() => crypto.randomUUID());
  const set = (key: keyof typeof values) => (value: string) => setValues((current) => ({ ...current, [key]: value }));

  const problems = findProblems(values, data);
  const shown: Partial<typeof problems> = submitted ? problems : {};
  const dues = data.fee.dues ?? "0";
  const rest = problems.amount ? null : String((paise(dues) - paise(values.amount)) / 100);

  const addFiles = (chosen: File[]) => {
    const problemOf = ({ name, size }: File) => (!/\.(pdf|jpe?g|png)$/i.test(name) ? "Choose a PDF, JPG or PNG file" : size > MAX_BYTES ? TOO_LARGE : "");
    const wrong = chosen.find(problemOf);
    const next = [...files, ...chosen.filter((file) => !problemOf(file))];
    setFileProblem(wrong ? `${problemOf(wrong)}. ${wrong.name} was not added.` : next.length > MAX_FILES ? `Add up to ${MAX_FILES} files to one payment.` : "");
    setFiles(next.slice(0, MAX_FILES));
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (sending.current || Object.values(problems).some(Boolean)) return;
    sending.current = true;
    setBusy(true);
    try {
      const form = new FormData();
      const fields = { ...values, amount: values.amount.trim(), restAsConcession: String(canGiveConcession && restAsConcession), currentDues: dues, requestId };
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      for (const file of files) form.append("files", file);
      onSaved(unwrapData<SavedPayment>(await consultancyApi.pay(studentId, form)));
    } catch (error) {
      toast.error("The payment was not saved", errorText(error));
      // What the user entered stays in the form.
      if (error instanceof ApiError && error.status === 409) onStale();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={save} className="space-y-5 p-4 sm:p-5">
      <div className="max-w-xs">
        <DateInput label="Select Date" required value={values.paidOn} error={shown.paidOn} onChange={set("paidOn")} />
      </div>
      <section className="rounded-lg border border-borderline">
        <h3 className="rounded-t-lg border-b border-borderline bg-brand-soft/60 px-4 py-2 text-sm font-semibold text-brand">Consultancy Fee Pay</h3>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          <Select label="Fee Name" aria-label="Fee Name" value={data.feeName} options={[{ value: data.feeName, label: data.feeName }]} onChange={() => undefined} />
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink">Current Due Amount</span>
            <span className="flex h-9 items-center rounded-lg bg-subtle px-3 text-sm font-semibold tabular-nums text-ink">{rupees(dues)}</span>
          </div>
          <div>
            <Input label="Pay Amount (₹)" aria-label="Pay Amount" required inputMode="decimal" maxLength={11} value={values.amount} error={shown.amount} onChange={(event) => set("amount")(event.target.value)} />
            {canGiveConcession && (
              <label className="mt-2 flex items-start gap-2 text-sm text-ink">
                <input type="checkbox" checked={restAsConcession} onChange={(event) => setRestAsConcession(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-borderline accent-indigo-600" />
                Rest Amount Concession
              </label>
            )}
            {rest !== null && (
              restAsConcession && canGiveConcession
                ? <p className="mt-1.5 text-xs text-amber-700">{Number(rest) > 0 ? `${rupees(rest)} will be given as a concession, and nothing will be due.` : "Nothing is left for a concession."}</p>
                : <p className="mt-1.5 text-xs text-ink-muted">Due after this payment: {rupees(rest)}</p>
            )}
          </div>
          <Select label="Select Mode" aria-label="Select Mode" required placeholder="Select mode" value={values.mode} error={shown.mode} options={Object.entries(PAYMENT_MODES).map(([value, label]) => ({ value, label }))} onChange={(event) => set("mode")(event.target.value)} />
          <MultiSelect
            label="Ledger Name"
            single
            required
            placeholder="Search and select…"
            options={data.ledgers.map(({ id, name, bankAccount, company }) => ({ value: id, label: name, hint: [bankAccount, company].filter(Boolean).join(" · ") }))}
            values={values.ledgerId ? [values.ledgerId] : []}
            error={data.ledgers.length ? shown.ledgerId : problems.ledgerId}
            onChange={([id]) => set("ledgerId")(id ?? "")}
          />
          <Input
            label="UTR No."
            aria-label="UTR No."
            required={values.mode !== "CASH"}
            maxLength={100}
            value={values.utr}
            error={shown.utr}
            hint={values.mode === "CASH" ? "Optional for cash." : values.mode === "CHEQUE" ? "Enter the cheque number with the bank, such as 123456-HDFC." : "Each number can be used once."}
            onChange={(event) => set("utr")(event.target.value)}
          />
          <Field label="File" error={fileProblem} hint={`${TOO_LARGE}. Up to ${MAX_FILES} PDF, JPG or PNG files. Only permitted staff can open them.`}>
            <label className="inline-flex h-9 w-fit cursor-pointer items-center gap-2 rounded-lg border border-borderline bg-white px-3 text-sm font-medium text-ink focus-within:ring-2 focus-within:ring-brand/25 hover:bg-subtle">
              <Upload className="h-4 w-4" />Choose Files
              <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" aria-label="Choose Files" className="sr-only" onChange={(event) => { addFiles([...(event.target.files ?? [])]); event.target.value = ""; }} />
            </label>
            {files.map((file, index) => (
              <span key={`${index}-${file.name}`} className="flex items-center gap-2 text-xs text-ink-secondary">
                <span className="truncate">{file.name}</span>
                <button type="button" aria-label={`Remove ${file.name}`} onClick={() => { setFiles(files.filter((_, i) => i !== index)); setFileProblem(""); }} className="rounded p-0.5 text-ink-muted hover:text-rose-600"><X className="h-3.5 w-3.5" /></button>
              </span>
            ))}
          </Field>
          <Textarea label="Narration" aria-label="Narration" maxLength={500} value={values.narration} onChange={(event) => set("narration")(event.target.value)} />
        </div>
      </section>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button type="submit" loading={busy}>Fee Payment</Button>
      </div>
    </form>
  );
}

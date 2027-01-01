"use client";

import React, { useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { formChoices, ruleCodeOf } from "@/features/dropdowns/options";
import { builtInFields } from "@/features/custom-fields/builtInFields";
import { CustomFieldInputs } from "@/features/custom-fields/CustomFieldInputs";
import { missingFields, type FieldValues } from "@/features/custom-fields/types";
import { ApiError, unwrapData } from "@/lib/api-client";
import { CARD_TYPES, consultancyApi, PAYMENT_MODES, rupees, type PaymentFormData, type PaymentMode, type SavedPayment } from "./types";

const MAX_FILES = 5, MAX_BYTES = 200 * 1024;
const TOO_LARGE = "Each file must be 200 KB or smaller";
const paise = (value: string) => Math.round(Number(value) * 100);

const EMPTY = {
  paidAt: "", amount: "", ledgerId: "", mode: "", receivedBy: "", narration: "",
  utr: "", senderName: "", cardType: "", cardLast4: "", approvalNumber: "", chequeNumber: "", chequeDate: "", chequeBank: "",
};
type Values = typeof EMPTY;
type Key = keyof Values;
const COMMON = ["paidAt", "amount", "ledgerId", "mode", "receivedBy", "narration"] as const;
/** The details each mode needs. Only these are sent, because the server refuses the details of another mode. */
const DETAILS: Record<PaymentMode, readonly Key[]> = {
  CASH: [],
  UPI: ["utr"],
  BANK_TRANSFER: ["senderName", "utr"],
  CARD: ["cardType", "cardLast4", "approvalNumber"],
  CHEQUE: ["chequeNumber", "chequeDate", "chequeBank"],
};
/** What to attach. Only cash can be saved without a file. */
const FILE_NAMES: Record<PaymentMode, string> = { CASH: "File", UPI: "Payment Screenshot", BANK_TRANSFER: "Bank Receipt", CARD: "Card Slip", CHEQUE: "Cheque Photo" };

/** The built-in mode that decides the details. An added mode has the details of the one it works like. */
const modeOf = (values: Values, data: PaymentFormData) => ruleCodeOf(data.modes, values.mode) as PaymentMode | "";

/** Refuses what the server would refuse too, so the user sees it beside the field. */
const findProblems = (values: Values, files: File[], data: PaymentFormData, open: string): Partial<Record<Key | "files", string>> => {
  const amount = values.amount.trim(), mode = modeOf(values, data), own = builtInFields(data.builtInFields);
  const missing = (key: Key, message: string) => (values[key].trim() ? undefined : own.missing(key, message));
  const all: Partial<Record<Key | "files", string>> = {
    paidAt: !values.paidAt ? own.missing("paidAt", "Choose the payment date and time.") : values.paidAt > data.now && values.paidAt > nowInIndia() ? own.problem("paidAt", "The payment date and time cannot be in the future.") : undefined,
    amount: !/^\d{1,8}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 ? own.problem("amount", "Enter an amount above zero, with at most 2 decimals.")
      : paise(amount) > paise(open) ? own.problem("amount", `This is more than the ${rupees(open)} that can be collected now.`) : undefined,
    ledgerId: data.ledgers.some(({ id }) => id === values.ledgerId) ? undefined
      : data.ledgers.length ? own.missing("ledgerId", "Choose the account that received the money.") : "There is no active ledger. Add one in Manage Ledgers on the Fees Receivable page.",
    mode: mode ? undefined : own.missing("mode", "Choose the payment mode."),
    receivedBy: missing("receivedBy", "Enter who took the payment."),
    narration: missing("narration", "Enter the narration."),
    utr: missing("utr", "Enter the UTR number."),
    senderName: missing("senderName", "Enter the sender's name."),
    cardType: missing("cardType", "Choose the card type."),
    cardLast4: /^\d{4}$/.test(values.cardLast4.trim()) ? undefined : own.problem("cardLast4", "Enter only the last 4 digits."),
    approvalNumber: /^[A-Za-z0-9]{1,12}$/.test(values.approvalNumber.trim()) ? undefined : own.problem("approvalNumber", "Enter the approval number from the slip."),
    chequeNumber: /^\d{4,12}$/.test(values.chequeNumber.trim()) ? undefined : own.problem("chequeNumber", "Enter the cheque number, 4 to 12 digits."),
    chequeDate: missing("chequeDate", "Choose the date on the cheque."),
    chequeBank: missing("chequeBank", "Enter the bank of the cheque."),
    files: mode && mode !== "CASH" && !files.length ? `Add the ${FILE_NAMES[mode].toLowerCase()}.` : undefined,
  };
  const asked: ReadonlyArray<Key | "files"> = [...COMMON, ...(mode ? DETAILS[mode] : []), "files"];
  return Object.fromEntries(asked.map((key) => [key, all[key]]));
};
/** The form may stay open for a while after the server sent its time. */
const nowInIndia = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16);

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
  const [values, setValues] = useState<Values>({ ...EMPTY, paidAt: data.now, receivedBy: data.receivedBy });
  const [restAsConcession, setRestAsConcession] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [extra, setExtra] = useState<FieldValues>({});
  const [fileProblem, setFileProblem] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);
  // One ID per opened form, so a repeated submission is saved only once.
  const [requestId] = useState(() => crypto.randomUUID());
  const set = (key: Key) => (value: string) => setValues((current) => ({ ...current, [key]: value }));

  const dues = data.fee.dues ?? "0", waiting = data.fee.chequesPending;
  const open = String((paise(dues) - paise(waiting)) / 100);
  const mode = modeOf(values, data);
  const problems = findProblems(values, files, data, open);
  const shown = submitted ? problems : {};
  const extraFields = data.customFields ?? [], missing = missingFields(extraFields, extra);
  // The bank may still refuse a cheque, so a concession waits until it is cleared.
  const own = builtInFields(data.builtInFields);
  const concessionAllowed = canGiveConcession && mode !== "CHEQUE" && !own.isHidden("concession");
  const rest = problems.amount ? null : String((paise(open) - paise(values.amount)) / 100);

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
    if (sending.current || !mode || Object.values(problems).some(Boolean) || Object.keys(missing).length) return;
    sending.current = true;
    setBusy(true);
    try {
      const form = new FormData();
      for (const key of [...COMMON, ...DETAILS[mode]]) form.append(key, key === "mode" ? mode : values[key].trim());
      if (values.mode !== mode) form.append("modeOption", values.mode);
      for (const [key, value] of Object.entries({ restAsConcession: String(concessionAllowed && restAsConcession), currentDues: dues, requestId })) form.append(key, value);
      if (extraFields.length) form.append("customFields", JSON.stringify(Object.fromEntries(extraFields.flatMap(({ id }) => (extra[id]?.trim() ? [[id, extra[id]]] : [])))));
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

  const field = (key: Key, original: string, { hint, ...extra }: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string } = {}) => {
    const label = key === "amount" ? `${own.name(key, original)} (₹)` : own.name(key, original);
    return <Input label={label} aria-label={label} required value={values[key]} error={shown[key]} onChange={(event) => set(key)(event.target.value)} hint={own.hint(key, hint)} {...extra} />;
  };
  const feeName = own.name("feeName", "Fee Name"), modeName = own.name("mode", "Select Mode"), cardType = own.name("cardType", "Card Type"), narration = own.name("narration", "Narration");

  return (
    <form noValidate onSubmit={save} className="space-y-5 p-4 sm:p-5">
      <section className="rounded-lg border border-borderline">
        <h3 className="rounded-t-lg border-b border-borderline bg-brand-soft/60 px-4 py-2 text-sm font-semibold text-brand">Consultancy Fee Pay</h3>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {!own.isHidden("feeName") && <Select label={feeName} aria-label={feeName} hint={own.hint("feeName")} value={data.feeName} options={[{ value: data.feeName, label: data.feeName }]} onChange={() => undefined} />}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink">{own.name("dues", "Current Due Amount")}</span>
            <span className="flex h-9 items-center rounded-lg bg-subtle px-3 text-sm font-semibold tabular-nums text-ink">{rupees(dues)}</span>
            {own.hint("dues") && <p className="text-xs text-ink-muted">{own.hint("dues")}</p>}
            {Number(waiting) > 0 && <p className="text-xs text-amber-700">Cheques of {rupees(waiting)} are waiting, so {rupees(open)} can be collected now.</p>}
          </div>
          <div>
            {field("amount", "Pay Amount", { inputMode: "decimal", maxLength: 11 })}
            {concessionAllowed && (
              <label className="mt-2 flex items-start gap-2 text-sm text-ink">
                <input type="checkbox" checked={restAsConcession} onChange={(event) => setRestAsConcession(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-borderline accent-indigo-600" />
                {own.name("concession", "Rest Amount Concession")}
              </label>
            )}
            {concessionAllowed && own.hint("concession") && <p className="mt-1 text-xs text-ink-muted">{own.hint("concession")}</p>}
            {mode === "CHEQUE"
              ? <p className="mt-1.5 text-xs text-amber-700">The dues go down only after the cheque is cleared.</p>
              : rest !== null && (
                restAsConcession && concessionAllowed
                  ? <p className="mt-1.5 text-xs text-amber-700">{Number(rest) > 0 ? `${rupees(rest)} will be given as a concession.` : "Nothing is left for a concession."}</p>
                  : <p className="mt-1.5 text-xs text-ink-muted">Left to collect after this payment: {rupees(rest)}</p>
              )}
          </div>
          {field("paidAt", "Payment Date and Time", { type: "datetime-local", max: nowInIndia(), hint: "Time in India." })}
          <Select label={modeName} aria-label={modeName} hint={own.hint("mode")} required placeholder="Select mode" value={values.mode} error={shown.mode} options={data.modes.length ? formChoices(data.modes, null) : Object.entries(PAYMENT_MODES).map(([value, label]) => ({ value, label }))} onChange={(event) => set("mode")(event.target.value)} />
          <MultiSelect
            label={own.name("ledgerId", "Ledger Name (account that received the money)")}
            hint={own.hint("ledgerId")}
            single
            required
            placeholder="Search and select…"
            options={data.ledgers.map(({ id, name, bankAccount, company }) => ({ value: id, label: name, hint: [bankAccount, company].filter(Boolean).join(" · ") }))}
            values={values.ledgerId ? [values.ledgerId] : []}
            error={data.ledgers.length ? shown.ledgerId : problems.ledgerId}
            onChange={([id]) => set("ledgerId")(id ?? "")}
          />
          {mode === "BANK_TRANSFER" && field("senderName", "Sender's Name", { maxLength: 120 })}
          {(mode === "UPI" || mode === "BANK_TRANSFER") && field("utr", "Reference / UTR No.", { maxLength: 100, hint: "Each number can be used once." })}
          {mode === "CARD" && (
            <>
              <Select label={cardType} aria-label={cardType} hint={own.hint("cardType")} required placeholder="Select card type" value={values.cardType} error={shown.cardType} options={Object.entries(CARD_TYPES).map(([value, label]) => ({ value, label }))} onChange={(event) => set("cardType")(event.target.value)} />
              <div>
                <Input label={own.name("cardLast4", "Last 4 Digits of the Card")} aria-label={own.name("cardLast4", "Last 4 Digits of the Card")} required inputMode="numeric" maxLength={4} autoComplete="off" value={values.cardLast4} error={shown.cardLast4} onChange={(event) => set("cardLast4")(event.target.value)} hint="Never write the full card number or CVV." />
                {own.hint("cardLast4") && <p className="mt-1 text-xs text-ink-muted">{own.hint("cardLast4")}</p>}
              </div>
              {field("approvalNumber", "Approval No.", { maxLength: 12, autoComplete: "off", hint: "Printed on the card slip." })}
            </>
          )}
          {mode === "CHEQUE" && (
            <>
              {field("chequeNumber", "Cheque No.", { inputMode: "numeric", maxLength: 12 })}
              {field("chequeDate", "Date on the Cheque", { type: "date" })}
              {field("chequeBank", "Bank of the Cheque", { maxLength: 120 })}
            </>
          )}
          {field("receivedBy", "Payment Taken By", { maxLength: 120, hint: "Your own name is saved too, as the person who made this entry." })}
          <Field label={mode ? FILE_NAMES[mode] : "File"} required={Boolean(mode) && mode !== "CASH"} error={fileProblem || shown.files} hint={`${mode === "CASH" ? "Optional for cash. " : ""}${TOO_LARGE}. Up to ${MAX_FILES} PDF, JPG or PNG files. Only permitted staff can open them.`}>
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
          <Textarea label={narration} aria-label={narration} hint={own.hint("narration")} required maxLength={500} value={values.narration} error={shown.narration} onChange={(event) => set("narration")(event.target.value)} />
          {extraFields.length > 0 && (
            <>
              <h4 className="border-t border-borderline pt-4 text-sm font-semibold text-ink sm:col-span-2">Additional Details</h4>
              <CustomFieldInputs fields={extraFields} values={extra} errors={submitted ? missing : {}} onChange={(id, value) => setExtra((current) => ({ ...current, [id]: value }))} />
            </>
          )}
        </div>
      </section>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button type="submit" loading={busy}>{mode === "CHEQUE" ? "Save Cheque" : "Fee Payment"}</Button>
      </div>
    </form>
  );
}

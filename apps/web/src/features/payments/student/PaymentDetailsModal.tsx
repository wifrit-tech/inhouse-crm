"use client";

import { useEffect, useState } from "react";
import { Download, Eye } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { openBlob } from "@/lib/api-client";
import { formatDate, formatDateTime, humanizeEnum } from "@/lib/cn";
import { METHODS } from "../OnlinePaymentDetails";
import { money } from "../registration/registration-payment";
import { downloadPaymentFile, PAYMENT_KIND, PAYMENT_STATUS, paymentFiles, readOnlineDetails, type StudentOnlineDetails, type StudentPayment } from "./student-payments";

interface FileProps { path: string; name: string; saveAs: string }

const useFileAction = () => {
  const toast = useToast();
  return async (action: Promise<void>) => {
    try { await action; } catch (error) { toast.error("The file could not be opened", error instanceof Error ? error.message : "Please try again."); }
  };
};

export function DownloadButton({ path, name, saveAs, label = "Download" }: FileProps & { label?: string }) {
  const run = useFileAction();
  return <Button size="sm" variant="secondary" aria-label={`Download ${name}`} icon={<Download className="h-3.5 w-3.5" />} onClick={() => void run(downloadPaymentFile(path, saveAs))}>{label}</Button>;
}

export function FileButtons(file: FileProps) {
  const run = useFileAction();
  return (
    <>
      <Button size="sm" variant="secondary" aria-label={`View ${file.name}`} icon={<Eye className="h-3.5 w-3.5" />} onClick={() => void run(openBlob(file.path))}>View</Button>
      <DownloadButton {...file} />
    </>
  );
}

/** What the student should know about a payment, besides its status. */
export function PaymentNotes({ payment }: { payment: StudentPayment }) {
  return (
    <>
      {payment.submittedAmount !== null && <p className="mt-1 text-sm text-ink-secondary">You entered {money(payment.submittedAmount)}. Accounts verified {money(payment.amount)}.</p>}
      {payment.isRepeat && <p className="mt-1 text-sm text-ink-secondary">This receipt is for a payment that is already in this list, so it is not counted again.</p>}
      {payment.reason && <p className="mt-1 break-words text-sm text-rose-700">Reason: {payment.reason}</p>}
    </>
  );
}

/** Saved details show at once. An online payment also asks Razorpay once per opening, never on a timer. */
export function PaymentDetailsModal({ payment, onClose }: { payment: StudentPayment; onClose: () => void }) {
  const { id, hasOnlineDetails } = payment;
  const [online, setOnline] = useState<StudentOnlineDetails | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasOnlineDetails) return;
    let closed = false;
    readOnlineDetails(id).then(
      (details) => { if (!closed) setOnline(details); },
      (reason) => { if (!closed) setError(reason instanceof Error ? reason.message : "Please try again."); },
    );
    return () => { closed = true; };
  }, [id, hasOnlineDetails]);

  const isLoading = hasOnlineDetails && !online && !error;
  const fromRazorpay = (value?: string | null) => value || (isLoading ? "Loading…" : "Not available");
  const { label, tone } = PAYMENT_STATUS[payment.status];
  const rows: Array<readonly [string, string]> = [
    ["Fee type", PAYMENT_KIND[payment.kind]],
    online?.paidAt ? ["Date and time", formatDateTime(online.paidAt)] : ["Date", formatDate(payment.date)],
    ["Paid through", payment.mode],
    ...(hasOnlineDetails
      ? [
          ["Payment method", fromRazorpay(online?.method && (METHODS[online.method] ?? humanizeEnum(online.method)))],
          ["Bank reference / UTR", fromRazorpay(online?.bankReference)],
          ["Razorpay payment ID", online?.razorpayPaymentId || payment.reference || "Not available"],
        ] as const
      : [["UTR / Reference", payment.reference || "Not available"]] as const),
    ...(payment.receiptNo ? [["Receipt number", payment.receiptNo]] as const : []),
  ];
  const files = paymentFiles(payment);

  return (
    <Modal open onClose={onClose} title="Payment Details" footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      <div className="rounded-xl bg-subtle p-4 text-center">
        <p className="text-2xl font-semibold tabular-nums text-ink">{money(payment.amount)}</p>
        <div className="mt-2"><Badge tone={tone}>{label}</Badge></div>
        <PaymentNotes payment={payment} />
      </div>
      {(error || (online && !online.razorpayReachable)) && (
        <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
          {error ? `The bank details could not be loaded. ${error}` : "Razorpay did not answer, so only saved details are shown. Open this again later for the method and bank reference."}
        </p>
      )}
      <dl className="mt-2 divide-y divide-borderline">
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-4 py-2.5 text-sm">
            <dt className="shrink-0 text-ink-secondary">{name}</dt>
            <dd className="break-words text-right font-medium text-ink [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      {files.length > 0 && (
        <ul className="mt-2 space-y-2 border-t border-borderline pt-4">
          {files.map(({ path, label: name, saveAs }) => (
            <li key={path} className="flex items-center justify-between gap-3">
              <span className="text-sm text-ink-secondary">{name}</span>
              <span className="flex gap-2"><FileButtons path={path} name={`${name} of ${money(payment.amount)}`} saveAs={saveAs} /></span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

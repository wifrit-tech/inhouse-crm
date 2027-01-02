"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { paymentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { formatDateTime, humanizeEnum } from "@/lib/cn";
import type { OnlinePaymentRecord } from "@/lib/types";

export const METHODS: Record<string, string> = { upi: "UPI", card: "Card", netbanking: "Net banking", wallet: "Wallet", emi: "EMI", paylater: "Pay later" };

/** The API allows the same two roles. This only hides a button that would be refused. */
export const canViewOnlineDetails = (role?: string) =>
  ["ACCOUNTS", "CRM_ORGANIZATION_ADMIN"].includes(role?.toUpperCase() ?? "");

/** Read when opened, never on a timer: each opening asks Razorpay once. */
export function OnlinePaymentDetails({ paymentId, onClose }: { paymentId: string | null; onClose: () => void }) {
  return paymentId ? <DetailsDialog key={paymentId} paymentId={paymentId} onClose={onClose} /> : null;
}

function DetailsDialog({ paymentId, onClose }: { paymentId: string; onClose: () => void }) {
  const [details, setDetails] = useState<OnlinePaymentRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let closed = false;
    paymentsApi.onlineDetails(paymentId).then(
      (response) => { if (!closed) setDetails(unwrapData<OnlinePaymentRecord>(response)); },
      (reason) => { if (!closed) setError(reason instanceof Error ? reason.message : "Please try again."); },
    );
    return () => { closed = true; };
  }, [paymentId]);

  const rows: Array<[string, string | null]> = details
    ? [
        ["Student", `${details.studentName} (${details.registrationId})`],
        ["Amount", details.amount.toLocaleString("en-IN", { style: "currency", currency: "INR" })],
        ["Status", humanizeEnum(details.status)],
        ["Date and time", details.paidAt && formatDateTime(details.paidAt)],
        ["Payment method", details.method && (METHODS[details.method] ?? humanizeEnum(details.method))],
        ["Bank reference / UTR", details.bankReference],
        ["Razorpay payment ID", details.razorpayPaymentId],
        // Older payments came through a link that a counsellor created.
        ...(details.razorpayLinkId
          ? [["Payment link ID", details.razorpayLinkId], ["Link created by", details.createdBy]] satisfies Array<[string, string | null]>
          : [["Razorpay order ID", details.razorpayOrderId]] satisfies Array<[string, string | null]>),
      ]
    : [];

  return (
    <Modal open onClose={onClose} title="Online Payment Details" footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {error && <p className="py-8 text-center text-sm text-rose-600">Could not load the details. {error}</p>}
      {!details && !error && <p className="py-8 text-center text-sm text-ink-muted">Loading details…</p>}
      {details && !details.razorpayReachable && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">Razorpay did not answer, so only saved details are shown. Open this again later for the method and bank reference.</p>
      )}
      <dl className="divide-y divide-borderline">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2.5 text-sm">
            <dt className="shrink-0 text-ink-secondary">{label}</dt>
            <dd className={`break-all text-right font-medium ${value ? "text-ink" : "text-ink-muted"}`}>{value || "Not available"}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

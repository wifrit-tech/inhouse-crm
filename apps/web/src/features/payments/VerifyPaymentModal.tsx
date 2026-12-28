"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, XCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input, Textarea } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { paymentsApi } from "@/lib/api";
import { apiBlob } from "@/lib/api-client";
import { cn, formatCurrency } from "@/lib/cn";
import type { PaymentRecord } from "@/lib/types";

interface VerifyPaymentModalProps {
  payment: PaymentRecord | null;
  onClose: () => void;
  onVerified: () => void;
}

/** Shared by the staff Payments page and the Accounts portal. */
export function VerifyPaymentModal({ payment, ...rest }: VerifyPaymentModalProps) {
  // Mounting per payment starts every review with fresh field values.
  return payment ? <VerifyPaymentDialog key={payment.id} active={payment} {...rest} /> : null;
}

function VerifyPaymentDialog({
  active,
  onClose,
  onVerified,
}: Omit<VerifyPaymentModalProps, "payment"> & { active: PaymentRecord }) {
  const toast = useToast();
  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [decision, setDecision] = useState<"VERIFIED" | "REJECTED">("VERIFIED");
  const [utr, setUtr] = useState(active.utr || "");
  const [amountPaid, setAmountPaid] = useState(String(active.amountPaid ?? active.amount ?? ""));
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!active?.hasProof) {
      setProofUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    apiBlob(`/api/organization/payments/${active.id}/proof`)
      .then(({ url }) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setProofUrl(url);
      })
      .catch(() => setProofUrl(null));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [active]);

  const handleConfirm = async () => {
    if (!active) return;
    if (decision === "VERIFIED") {
      if (!utr.trim()) {
        toast.error("UTR is required to verify a payment");
        return;
      }
      if (!amountPaid || Number(amountPaid) <= 0) {
        toast.error("Verified amount must be greater than zero");
        return;
      }
    } else if (!remarks.trim()) {
      toast.error("Rejection reason is required");
      return;
    }
    setSaving(true);
    try {
      await paymentsApi.verify(active.id, {
        decision,
        ...(utr.trim() ? { utr: utr.trim() } : {}),
        ...(amountPaid ? { amountPaid: Number(amountPaid) } : {}),
        ...(decision === "REJECTED" ? { reason: remarks.trim() } : { remarks: remarks.trim() }),
      });
      toast.success(
        decision === "VERIFIED" ? "Payment verified — receipt updated" : "Payment rejected",
      );
      onClose();
      onVerified();
    } catch (err) {
      toast.error("Verification failed", err instanceof Error ? err.message : "Error");
      // Someone else may have decided this payment already, so refresh the list.
      onVerified();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(active)}
      onClose={() => onClose()}
      title={`Verify Payment Proof — ${active?.id.slice(0, 10) || ""}`}
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose()}>Cancel</Button>
          <Button loading={saving} onClick={handleConfirm}>Confirm Verification</Button>
        </>
      }
    >
      {active && (
        <div className="grid gap-5 md:grid-cols-2">
          {/* Left: Receipt Preview */}
          <div className="flex flex-col justify-between rounded-xl border border-borderline bg-slate-50 p-4">
            {active.hasProof && proofUrl ? (
              <iframe
                src={proofUrl}
                title="Payment proof preview"
                className="h-72 w-full rounded-lg border border-borderline bg-white"
              />
            ) : (
              <div className="flex h-72 items-center justify-center rounded-lg border border-dashed border-borderline bg-white text-xs text-ink-muted">
                No receipt file attached
              </div>
            )}
            {active.hasProof && (
              <a
                href={proofUrl || `/api/organization/payments/${active.id}/proof`}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-brand hover:underline"
              >
                Open full receipt <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>

          {/* Right: Decision Controls */}
          <div className="space-y-4">
            <div className="rounded-xl border border-borderline bg-slate-50/70 p-3.5 text-xs space-y-1">
              <p><span className="text-ink-muted">Student:</span> <strong className="text-ink">{active.student?.fullName || active.student?.name || "—"}</strong></p>
              <p><span className="text-ink-muted">Stage:</span> <strong className="text-ink">{active.stage || "REGISTRATION"}</strong></p>
              <p><span className="text-ink-muted">Declared Amount:</span> <strong className="text-ink">{formatCurrency(active.amountPaid ?? active.amount)}</strong></p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDecision("VERIFIED")}
                className={cn(
                  "rounded-xl border p-3 text-left text-xs font-semibold transition-all",
                  decision === "VERIFIED"
                    ? "border-emerald-400 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300"
                    : "border-borderline bg-white text-ink-secondary hover:bg-subtle",
                )}
              >
                <CheckCircle2 className="mb-1 h-4 w-4 text-emerald-600" />
                Approve & Verify
              </button>
              <button
                type="button"
                onClick={() => setDecision("REJECTED")}
                className={cn(
                  "rounded-xl border p-3 text-left text-xs font-semibold transition-all",
                  decision === "REJECTED"
                    ? "border-rose-400 bg-rose-50 text-rose-800 ring-1 ring-rose-300"
                    : "border-borderline bg-white text-ink-secondary hover:bg-subtle",
                )}
              >
                <XCircle className="mb-1 h-4 w-4 text-rose-600" />
                Reject Payment
              </button>
            </div>

            <Input label="UTR / Reference" value={utr} onChange={(e) => setUtr(e.target.value)} />
            <Input label="Verified Amount (INR)" type="number" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} />
            <Textarea
              label={decision === "REJECTED" ? "Rejection Reason" : "Verification Remarks"}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Add verification note…"
            />
          </div>
        </div>
      )}
    </Modal>
  );
}

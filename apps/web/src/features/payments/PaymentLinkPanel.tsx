"use client";

import { useState } from "react";
import { Copy, RefreshCw, XCircle } from "lucide-react";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { studentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/cn";
import { money } from "./registration/registration-payment";
import type { PaymentLink, StudentDetail } from "@/lib/types";

type Action = "check" | "cancel";

const resultMessage: Partial<Record<PaymentLink["status"], string>> = {
  ACTIVE: "Not paid yet",
  PAID: "Payment received",
  EXPIRED: "This link has expired",
  CANCELLED: "Payment link cancelled",
  REVIEW: "This payment needs checking. Accounts has been told.",
};

interface PaymentLinkPanelProps {
  student: StudentDetail;
  /** Only the assigned counsellor may check or cancel an old link. The API enforces the same rule. */
  canManage: boolean;
  onChanged: () => void;
}

/** What the student has paid, and an older payment link if there is one. Students pay in their own portal now. */
export function PaymentLinkPanel({ student, canManage, onChanged }: PaymentLinkPanelProps) {
  const toast = useToast();
  const [busy, setBusy] = useState<Action | null>(null);
  const link = student.paymentLink, fee = student.registrationFee;
  const active = link?.status === "ACTIVE";

  const run = async (action: Action, request: () => Promise<unknown>) => {
    setBusy(action);
    try {
      const { status } = unwrapData<PaymentLink>(await request());
      toast.success(resultMessage[status] ?? "Payment link updated");
    } catch (err) {
      toast.error("Payment link failed", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link", "Select the link and copy it yourself.");
    }
  };

  // The detail request has not finished yet.
  if (student.registrationPaid === undefined || !fee) return null;

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">Registration Fee</h3>
      <div className="space-y-3 rounded-xl border border-borderline p-3.5">
        <p className={`text-sm font-medium ${student.registrationPaid ? "text-emerald-700" : "text-ink"}`}>{student.registrationPaid ? "Registration complete" : "The student pays from the Payment section of the student portal."}</p>
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {([["Paid", fee.paid], ["Pending", fee.pending], ["Remaining", fee.remaining]] as const).map(([label, value]) => (
            <div key={label}><dt className="text-xs text-ink-secondary">{label}</dt><dd className="font-semibold tabular-nums text-ink">{money(value)}</dd></div>
          ))}
        </dl>
        {link && (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-ink">
              {formatCurrency(link.amount)}
              {active && <span className="text-ink-muted"> · expires {formatDate(link.expiresAt)}</span>}
            </span>
            <StatusBadge status={link.status} />
          </div>
        )}
        {active && link.shortUrl && <p className="select-all break-all text-xs text-ink-secondary">{link.shortUrl}</p>}
        {canManage && active && (
          <div className="flex flex-wrap gap-2">
            {link.shortUrl && (
              <Button size="sm" variant="soft" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => void copy(link.shortUrl!)}>
                Copy Link
              </Button>
            )}
            <Button size="sm" variant="secondary" loading={busy === "check"} disabled={Boolean(busy)} icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void run("check", () => studentsApi.updatePaymentLink(student.id, link.id, "check"))}>
              Check Status
            </Button>
            <Button size="sm" variant="danger" loading={busy === "cancel"} disabled={Boolean(busy)} icon={<XCircle className="h-3.5 w-3.5" />} onClick={() => void run("cancel", () => studentsApi.updatePaymentLink(student.id, link.id, "cancel"))}>
              Cancel Link
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

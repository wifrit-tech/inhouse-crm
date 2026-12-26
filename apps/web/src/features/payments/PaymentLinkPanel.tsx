"use client";

import { useState } from "react";
import { Copy, Link2, RefreshCw, XCircle } from "lucide-react";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { studentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { formatCurrency, formatDate } from "@/lib/cn";
import type { PaymentLink, StudentDetail } from "@/lib/types";

type Action = "create" | "check" | "cancel";

const resultMessage: Partial<Record<PaymentLink["status"], string>> = {
  ACTIVE: "Not paid yet",
  PAID: "Payment received. Registration is complete.",
  EXPIRED: "This link has expired",
  CANCELLED: "Payment link cancelled",
  REVIEW: "This payment needs checking. Accounts has been told.",
};

interface PaymentLinkPanelProps {
  student: StudentDetail;
  /** Only the assigned counsellor may create, check or cancel a link. The API enforces the same rule. */
  canManage: boolean;
  onChanged: () => void;
}

export function PaymentLinkPanel({ student, canManage, onChanged }: PaymentLinkPanelProps) {
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const link = student.paymentLink;
  const active = link?.status === "ACTIVE";

  const run = async (action: Action, request: () => Promise<unknown>, successMessage?: string) => {
    setBusy(action);
    try {
      const { status } = unwrapData<PaymentLink>(await request());
      toast.success(successMessage ?? resultMessage[status] ?? "Payment link updated");
      setAmount("");
    } catch (err) {
      toast.error("Payment link failed", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const create = () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 1) {
      toast.error("Enter an amount of at least ₹1");
      return;
    }
    void run("create", () => studentsApi.createPaymentLink(student.id, value), "Payment link created");
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link", "Select the link and copy it yourself.");
    }
  };

  // The detail request has not finished yet, or this student has nothing to show.
  if (student.registrationPaid === undefined || (!link && !canManage && !student.registrationPaid)) return null;

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">Registration Fee</h3>
      <div className="space-y-3 rounded-xl border border-borderline p-3.5">
        {student.registrationPaid && <p className="text-sm font-medium text-emerald-700">Registration fee paid</p>}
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
        {canManage && !active && !student.registrationPaid && (
          <div className="flex items-end gap-2">
            <Input label="Amount (INR)" type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Button loading={busy === "create"} disabled={Boolean(busy)} icon={<Link2 className="h-4 w-4" />} onClick={create}>
              Create Link
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

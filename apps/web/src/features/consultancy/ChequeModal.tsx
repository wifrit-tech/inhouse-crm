"use client";

import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText } from "@/features/batches/types";
import { ApiError } from "@/lib/api-client";
import { consultancyApi, rupees, type StatementLine } from "./types";

/** Records the bank's answer to a cheque. */
export function ChequeModal({ studentId, line, onClose, onDone }: {
  studentId: string;
  line: StatementLine;
  onClose: () => void;
  /** The status was saved, or the statement on the screen is out of date. */
  onDone: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<"CLEARED" | "BOUNCED" | null>(null);
  // State changes only on the next render, which is too late for a fast second click.
  const sending = useRef(false);
  const cheque = line.cheque!;

  const save = async (status: "CLEARED" | "BOUNCED") => {
    if (sending.current) return;
    sending.current = true;
    setBusy(status);
    try {
      await consultancyApi.setCheque(studentId, line.id, status);
      toast.success(status === "CLEARED" ? "Cheque cleared" : "Cheque marked as bounced");
      onDone();
    } catch (error) {
      toast.error("The cheque was not changed", errorText(error));
      if (error instanceof ApiError && error.status === 409) onDone();
      sending.current = false;
      setBusy(null);
    }
  };

  return (
    <Modal
      open
      title={`Cheque ${cheque.number}`}
      subtitle={`${rupees(line.amount)} · ${cheque.bank} · dated ${calendarDay(cheque.date)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={Boolean(busy)} onClick={onClose}>Close</Button>
          <Button variant="danger" loading={busy === "BOUNCED"} disabled={Boolean(busy)} onClick={() => void save("BOUNCED")}>Bounced</Button>
          <Button loading={busy === "CLEARED"} disabled={Boolean(busy)} onClick={() => void save("CLEARED")}>Cleared</Button>
        </>
      }
    >
      <ul className="list-disc space-y-2 pl-5 text-sm text-ink-secondary">
        <li><strong className="text-ink">Cleared:</strong> the money is in the bank. {rupees(line.amount)} counts as paid and the dues go down.</li>
        <li><strong className="text-ink">Bounced:</strong> the bank refused it. The dues stay as they are.</li>
      </ul>
      <p className="mt-3 text-sm text-ink-secondary">The status cannot be changed afterwards. The student, the counsellor and Accounts are told.</p>
    </Modal>
  );
}

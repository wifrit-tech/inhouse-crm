"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { unwrapData } from "@/lib/api-client";
import { consultancyApi, rupees, type ConsultancyStudent, type FeeTotals } from "./types";

/** Adds or changes a student's total consultancy fee. */
export function FeeModal({ student, onClose, onSaved }: { student: ConsultancyStudent; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [totals, setTotals] = useState<FeeTotals | null>(null);
  const [totalFee, setTotalFee] = useState("");
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // One ID per opened form, so a double click is saved only once.
  const [requestId] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let current = true;
    consultancyApi.fee(student.studentId).then((response) => {
      if (!current) return;
      const data = unwrapData<FeeTotals>(response);
      setTotals(data);
      setTotalFee(data.totalFee ?? "");
    }).catch((error) => {
      if (!current) return;
      toast.error("Could not load the fee", errorText(error));
      onClose();
    });
    return () => {
      current = false;
    };
  }, [onClose, student.studentId, toast]);

  // Only a quick check for the user. The server calculates again with exact decimals.
  const settled = totals ? Number(totals.registration) + Number(totals.paid) + Number(totals.concession) : 0;
  const value = totalFee.trim();
  const problem = !/^\d{1,8}(\.\d{1,2})?$/.test(value) || Number(value) <= 0
    ? "Enter an amount above zero, with at most 8 digits and 2 decimals."
    : Number(value) < settled ? `This cannot be less than ${rupees(String(settled))}, which is already received or given as concession.`
    : totals?.totalFee && Number(value) === Number(totals.totalFee) ? "This is already the total fee."
    : undefined;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!totals || problem || busy) return;
    setBusy(true);
    try {
      await consultancyApi.setFee(student.studentId, { totalFee: value, currentTotalFee: totals.totalFee, note: note.trim() || undefined, requestId });
      toast.success("Total fee saved");
      onSaved();
    } catch (error) {
      toast.error("The fee was not saved", errorText(error));
      setBusy(false);
    }
  };

  const adding = !student.totalFee;
  return (
    <Modal
      open
      title={adding ? "Add Consultancy Fee" : "Edit Consultancy Fee"}
      subtitle={`${student.fullName} · ${student.registrationId}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="consultancy-fee-form" loading={busy} disabled={!totals}>Save Fee</Button>
        </>
      }
    >
      {!totals ? (
        <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>
      ) : (
        <form id="consultancy-fee-form" noValidate onSubmit={save} className="space-y-4">
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-subtle p-3 text-sm sm:grid-cols-4">
            {([["Registration fee received", totals.registration], ["Consultancy fee received", totals.paid], ["Concession", totals.concession], ["Dues now", totals.dues]] as const).map(([label, amount]) => (
              <div key={label}>
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className="font-semibold tabular-nums text-ink">{rupees(amount)}</dd>
              </div>
            ))}
          </dl>
          <Input
            label="Total Consultancy Fee (₹)"
            required
            autoFocus
            inputMode="decimal"
            maxLength={11}
            value={totalFee}
            error={submitted ? problem : undefined}
            hint="Including the registration fee."
            onChange={(event) => setTotalFee(event.target.value)}
          />
          <Input label="Note (optional)" maxLength={500} value={note} hint="Kept in the fee history." onChange={(event) => setNote(event.target.value)} />
        </form>
      )}
    </Modal>
  );
}

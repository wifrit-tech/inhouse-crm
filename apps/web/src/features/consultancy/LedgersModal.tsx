"use client";

import React, { useCallback, useState } from "react";
import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { consultancyApi, type ManagedLedger } from "./types";

const EMPTY = { name: "", bankAccount: "", company: "" };
const FIELDS = [["name", "Ledger Name"], ["bankAccount", "Bank Account"], ["company", "Company"]] as const;
const payments = (count: number) => `${count} ${count === 1 ? "payment" : "payments"}`;

/** Add, edit, deactivate and activate ledgers. They are never deleted, because old payments use them. */
export function LedgersModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [ledgers, setLedgers] = useState<ManagedLedger[] | null>(null);
  const [editing, setEditing] = useState<ManagedLedger | null>(null);
  const [values, setValues] = useState(EMPTY);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<ManagedLedger[]>(await consultancyApi.ledgers());
      if (run.isCurrent()) setLedgers(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the ledgers", errorText(error));
    }
  }, [toast]);
  const reload = useLiveData(load);

  const edit = (ledger: ManagedLedger | null) => {
    setEditing(ledger);
    setValues(ledger ? { name: ledger.name, bankAccount: ledger.bankAccount ?? "", company: ledger.company ?? "" } : EMPTY);
    setSubmitted(false);
  };
  const run = async (key: string, action: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
      toast.success(done);
      if (key === "form") edit(null);
      await reload();
    } catch (error) {
      toast.error("The ledger was not saved", errorText(error));
    } finally {
      setBusy("");
    }
  };
  const save = (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!values.name.trim()) return;
    void run("form", () => (editing ? consultancyApi.changeLedger(editing.id, values) : consultancyApi.addLedger(values)), editing ? "Ledger saved" : "Ledger added");
  };

  return (
    <Modal open size="xl" title="Manage Ledgers" subtitle="The accounts that receive consultancy fees." onClose={onClose}>
      <form noValidate onSubmit={save} className="mb-4 rounded-lg bg-subtle p-3">
        <h3 className="mb-2 text-sm font-semibold text-ink">{editing ? `Edit ${editing.name}` : "Add a ledger"}</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {FIELDS.map(([key, label]) => (
            <Input
              key={key}
              label={label}
              aria-label={label}
              required={key === "name"}
              maxLength={120}
              value={values[key]}
              error={key === "name" && submitted && !values.name.trim() ? "Enter a ledger name." : undefined}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
          ))}
        </div>
        {editing && editing.paymentCount > 0 && (
          <p className="mt-2 text-xs text-amber-700">
            {payments(editing.paymentCount)} already use this ledger and will show the new details. For a different account, deactivate this ledger and add a new one.
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2">
          {editing && <Button size="sm" variant="secondary" disabled={Boolean(busy)} onClick={() => edit(null)}>Cancel</Button>}
          <Button type="submit" size="sm" loading={busy === "form"} disabled={Boolean(busy)}>{editing ? "Save Ledger" : "Add Ledger"}</Button>
        </div>
      </form>

      {!ledgers && <p className="py-6 text-center text-sm text-ink-muted">Loading…</p>}
      {ledgers?.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">No ledgers yet. Add the first one above.</p>}
      <ul className="space-y-2">
        {ledgers?.map((ledger) => (
          <li key={ledger.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-borderline p-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                <span className="break-words">{ledger.name}</span>
                <Badge tone={ledger.isActive ? "emerald" : "slate"}>{ledger.isActive ? "Active" : "Inactive"}</Badge>
              </p>
              <p className="mt-0.5 break-words text-xs text-ink-muted">
                {[ledger.bankAccount ?? "No bank account", ledger.company, payments(ledger.paymentCount)].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" variant="secondary" disabled={Boolean(busy)} aria-label={`Edit ${ledger.name}`} icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => edit(ledger)}>Edit</Button>
              <Button
                size="sm"
                variant={ledger.isActive ? "danger" : "soft"}
                loading={busy === ledger.id}
                disabled={Boolean(busy)}
                aria-label={`${ledger.isActive ? "Deactivate" : "Activate"} ${ledger.name}`}
                title={ledger.isActive ? "It takes no new payments, and old payments keep it." : undefined}
                onClick={() => void run(ledger.id, () => consultancyApi.changeLedger(ledger.id, { isActive: !ledger.isActive }), ledger.isActive ? "Ledger deactivated" : "Ledger activated")}
              >
                {ledger.isActive ? "Deactivate" : "Activate"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

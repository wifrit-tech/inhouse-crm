"use client";

import React, { useCallback, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { AccountModal } from "./AccountModal";
import { money, receivingApi, type ReceivingAccount } from "./registration-payment";

/** Razorpay and the bank or UPI accounts, in the order in which they are offered to students. */
export function ReceivingAccounts() {
  const toast = useToast();
  const [accounts, setAccounts] = useState<ReceivingAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ReceivingAccount | "new" | null>(null);
  const close = useCallback(() => setEditing(null), []);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const next = await receivingApi.accounts();
      if (run.isCurrent()) setAccounts(next);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the accounts", error instanceof Error ? error.message : "Please try again.");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [toast]);
  const reload = useLiveData(load);

  const change = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error("The change was not saved", error instanceof Error ? error.message : "Please try again.");
    }
    await reload();
    setBusy(false);
  };
  const move = (index: number, by: 1 | -1) => {
    const order = accounts.map(({ id }) => id);
    [order[index], order[index + by]] = [order[index + by]!, order[index]!];
    void change(() => receivingApi.order(order));
  };

  const columns: Column<ReceivingAccount>[] = [
    {
      key: "order",
      header: "Order",
      render: (account, index) => (
        <div className="flex items-center gap-1">
          <span className="w-5 tabular-nums">{index + 1}</span>
          <button type="button" aria-label={`Move ${account.name} up`} disabled={busy || index === 0} onClick={() => move(index, -1)} className="rounded p-1 text-ink-muted hover:text-brand disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
          <button type="button" aria-label={`Move ${account.name} down`} disabled={busy || index === accounts.length - 1} onClick={() => move(index, 1)} className="rounded p-1 text-ink-muted hover:text-brand disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
        </div>
      ),
    },
    {
      key: "account",
      header: "Account",
      render: (account) => (
        <>
          <span className="font-medium">{account.name}</span>
          <span className="block text-xs text-ink-secondary">{account.kind === "RAZORPAY" ? "Online payment inside the portal" : [account.bankName, account.accountNumber, account.upiId].filter(Boolean).join(" · ")}</span>
          {!account.isReady && <span className="block text-xs text-rose-600">Razorpay is not set up on the server.</span>}
        </>
      ),
    },
    { key: "qr", header: "QR Code", render: ({ kind, hasQr }) => (kind === "RAZORPAY" ? "—" : hasQr ? "Added" : "Not added") },
    { key: "limit", header: "Daily Limit", render: ({ dailyLimit }) => (dailyLimit === null ? "Not set" : money(dailyLimit)) },
    { key: "used", header: "Used Today", render: ({ usedToday }) => money(usedToday) },
    { key: "status", header: "Status", render: ({ isActive }) => <Badge tone={isActive ? "emerald" : "slate"}>{isActive ? "On" : "Off"}</Badge> },
    {
      key: "actions",
      header: "Actions",
      render: (account) => (
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" />} aria-label={`Edit ${account.name}`} onClick={() => setEditing(account)}>Edit</Button>
          <Button size="sm" variant={account.isActive ? "danger" : "soft"} disabled={busy} aria-label={`Switch ${account.name} ${account.isActive ? "off" : "on"}`} onClick={() => void change(() => receivingApi.change(account.id, { isActive: !account.isActive }))}>{account.isActive ? "Switch Off" : "Switch On"}</Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="flex justify-end"><Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>Add Account</Button></div>
      <DataTable columns={columns} rows={accounts} rowKey={({ id }) => id} loading={loading} emptyTitle="No accounts yet" emptyDescription="Add a bank or UPI account." />
      {editing && (
        <AccountModal
          key={editing === "new" ? "new" : editing.id}
          account={editing === "new" ? null : editing}
          onClose={close}
          onSaved={() => { close(); void reload(); }}
        />
      )}
    </>
  );
}

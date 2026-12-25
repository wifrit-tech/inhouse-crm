"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable, Button, ConfirmDialog, safeUserMessage, useToast } from "../../../components/ui";
import { workspaceApi, type FollowUp } from "../../../lib/crm-workspace";

const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export default function FollowUpsPage() {
  const [items, setItems] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [cancelTarget, setCancelTarget] = useState<FollowUp | null>(null);
  const toast = useToast();
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await workspaceApi.listFollowUps();
      setItems(response.data?.items ?? []);
    } catch (reason) {
      setError(safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not load follow-ups."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { const initial = window.setTimeout(() => void load(), 0); const clock = window.setInterval(() => setNow(Date.now()), 60_000); return () => { window.clearTimeout(initial); window.clearInterval(clock); }; }, [load]);

  const act = async (item: FollowUp, action: "COMPLETE" | "CANCEL") => {
    if (busyId) return;
    setBusyId(item.id);
    setMessage("");
    setError("");
    try {
      await workspaceApi.updateFollowUp(item.leadId, item.id, action === "COMPLETE"
        ? { action, callOutcome: "OTHER" }
        : { action });
      setMessage(action === "COMPLETE" ? "Follow-up completed." : "Follow-up cancelled.");
      toast({ title: action === "COMPLETE" ? "Follow-up completed." : "Follow-up cancelled.", tone: "success" });
      await load();
    } catch (reason) {
      const text = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not update this follow-up."); setError(text); toast({ title: text, tone: "error" });
    } finally {
      setBusyId(null);
    }
  };

  const filtered = useMemo(() => items.filter((item) => `${item.lead?.name ?? ""} ${item.lead?.phone ?? ""} ${item.type} ${item.status}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())), [items, query]);
  const pending = items.filter((item) => item.status === "PENDING").length;
  const overdue = items.filter((item) => item.status === "PENDING" && now > 0 && new Date(item.scheduledAt).getTime() < now).length;
  const columns = [
    { key: "lead", header: "Lead", render: (item: FollowUp) => <div><Link href={`/dashboard/leads/detail/${item.leadId}`} className="font-semibold text-slate-900 hover:text-teal-800">{item.lead?.name ?? "Lead"}</Link><p className="text-xs text-slate-500">{item.lead?.phone ?? "No phone"}</p></div> },
    { key: "type", header: "Type", render: (item: FollowUp) => item.type.replaceAll("_", " ").toLocaleLowerCase() },
    { key: "scheduledAt", header: "Scheduled", render: (item: FollowUp) => <span className={item.status === "PENDING" && new Date(item.scheduledAt).getTime() < Date.now() ? "font-medium text-rose-700" : "text-slate-700"}>{formatDate(item.scheduledAt)}</span> },
    { key: "employee", header: "Owner", render: (item: FollowUp) => item.employee?.name ?? "Unassigned" },
    { key: "status", header: "Status", render: (item: FollowUp) => <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${item.status === "PENDING" ? "bg-blue-50 text-blue-800" : item.status === "COMPLETED" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{item.status.replaceAll("_", " ")}</span> },
    { key: "actions", header: "Actions", render: (item: FollowUp) => item.status === "PENDING" ? <div className="flex gap-2"><Button variant="secondary" loading={busyId === item.id} disabled={busyId !== null} onClick={() => void act(item, "COMPLETE")} className="min-h-8 px-2.5 text-xs">Complete</Button><Button variant="ghost" disabled={busyId !== null} onClick={() => setCancelTarget(item)} className="min-h-8 px-2.5 text-xs text-rose-700">Cancel</Button></div> : <span className="text-xs text-slate-400">—</span> },
  ];

  return <div className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-medium text-teal-700">LEAD WORKFLOW</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Follow-ups</h1><p className="mt-2 text-sm text-slate-500">Review scheduled calls and keep lead conversations moving.</p></div><Button variant="secondary" onClick={() => void load()} loading={loading}>Refresh</Button></header>
    <section className="grid gap-3 sm:grid-cols-2" aria-label="Follow-up summary"><article className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">Pending</p><p className="mt-2 text-2xl font-semibold">{loading ? "—" : pending}</p></article><article className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">Overdue</p><p className="mt-2 text-2xl font-semibold text-rose-700">{loading ? "—" : overdue}</p></article></section>
    {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</p>}
    <section className="space-y-4"><label className="block"><span className="sr-only">Search follow-ups</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search leads, phone, type or status" className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 sm:max-w-md" /></label><DataTable rows={filtered} columns={columns} getRowId={(item) => item.id} loading={loading} error={error} onRetry={() => void load()} emptyTitle={query ? "No matching follow-ups" : "No follow-ups scheduled"} /></section>
    <ConfirmDialog open={Boolean(cancelTarget)} onClose={() => setCancelTarget(null)} onConfirm={() => { if (cancelTarget) void act(cancelTarget, "CANCEL"); setCancelTarget(null); }} title="Cancel follow-up" description="Cancel this scheduled follow-up?" loading={busyId !== null} />
  </div>;
}

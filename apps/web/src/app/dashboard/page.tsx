"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Clock3, GraduationCap, UsersRound, UserRoundPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { workspaceApi, type FollowUp, type Lead } from "../../lib/crm-workspace";

type LeadStats = {
  byStatus?: Array<{ status: string; count: number }>;
  summary?: { total?: number; new?: number; converted?: number };
};

const statusStyle = (status: string) => {
  if (["CONVERTED", "WON", "REGISTERED"].includes(status)) return "bg-emerald-50 text-emerald-700 ring-emerald-600/10";
  if (["LOST", "CANCELLED"].includes(status)) return "bg-slate-100 text-slate-600 ring-slate-500/10";
  if (["NEW", "OPEN"].includes(status)) return "bg-blue-50 text-blue-700 ring-blue-600/10";
  return "bg-amber-50 text-amber-700 ring-amber-600/10";
};

const timeLabel = (value: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(value));

export default function DashboardPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [stats, setStats] = useState<LeadStats>({});
  const [teamSize, setTeamSize] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const can = (permission: string) => Boolean(permissions[permission] && permissions[permission] !== "NONE");

  useEffect(() => {
    let active = true;
    workspaceApi.currentUser().then(async (profile) => {
      if (!active) return;
      const grants = profile.data?.permissions ?? {};
      setPermissions(grants);
      setName(profile.data?.name?.trim().split(/\s+/)[0] ?? "there");
      const [leadResult, statsResult, employeeResult, followUpResult] = await Promise.allSettled([
        workspaceApi.listLeads(),
        grants["reports:read"] && grants["reports:read"] !== "NONE" ? workspaceApi.leadStats() : Promise.resolve(null),
        grants["users:manage"] && grants["users:manage"] !== "NONE" ? workspaceApi.employees() : Promise.resolve(null),
        grants["leads:read"] && grants["leads:read"] !== "NONE" ? workspaceApi.listFollowUps() : Promise.resolve(null),
      ]);
      if (!active) return;
      if (leadResult.status === "fulfilled") setLeads(Array.isArray(leadResult.value.data) ? leadResult.value.data : []);
      else setError(leadResult.reason instanceof Error ? leadResult.reason.message : "Could not load leads.");
      if (statsResult.status === "fulfilled" && statsResult.value) setStats(statsResult.value.data ?? {});
      if (employeeResult.status === "fulfilled" && employeeResult.value) setTeamSize(Array.isArray(employeeResult.value.data) ? employeeResult.value.data.length : 0);
      if (followUpResult.status === "fulfilled" && followUpResult.value) setFollowUps(followUpResult.value.data?.items ?? []);
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load your workspace."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const statusRows = Array.isArray(stats.byStatus) ? stats.byStatus : [];
  const totalLeads = stats.summary?.total ?? (statusRows.reduce((sum, row) => sum + row.count, 0) || leads.length);
  const newCount = stats.summary?.new ?? statusRows.find((row) => row.status === "NEW")?.count ?? leads.filter((lead) => lead.status === "NEW").length;
  const convertedCount = stats.summary?.converted ?? 0;
  const upcoming = useMemo(() => followUps.filter((item) => item.status === "PENDING").sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).slice(0, 5), [followUps]);
  const metrics = [
    { label: "Leads in view", value: totalLeads, note: "Visible in your workspace", icon: UsersRound, tone: "blue" },
    { label: "New leads", value: newCount, note: "Awaiting first contact", icon: UserRoundPlus, tone: "violet" },
    { label: "Converted", value: can("reports:read") ? convertedCount : "—", note: can("reports:read") ? "Recorded conversions" : "Reports access required", icon: GraduationCap, tone: "emerald" },
    { label: "Team members", value: teamSize ?? "—", note: teamSize === null ? "Not available for your role" : "Active organization team", icon: UsersRound, tone: "amber" },
  ] as const;
  const tones = { blue: "bg-blue-50 text-blue-700", violet: "bg-violet-50 text-violet-700", emerald: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-700" };

  return <div className="space-y-7">
    <section className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-5 shadow-sm sm:px-7 sm:py-6">
      <div><p className="text-xs font-semibold uppercase tracking-[.14em] text-blue-700">Workspace overview</p><h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 sm:text-[28px]">Good morning, {name}</h2><p className="mt-1.5 max-w-xl text-sm text-slate-500">Here’s a clear view of the lead activity and follow-ups in your workspace.</p></div>
      <Link href="/dashboard/leads" aria-disabled={!can("leads:create")} tabIndex={can("leads:create") ? 0 : -1} onClick={(event) => { if (!can("leads:create")) event.preventDefault(); }} className={`inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${!can("leads:create") ? "cursor-not-allowed opacity-50" : ""}`}><UserRoundPlus size={16} />Add a lead</Link>
    </section>

    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Workspace metrics">
      {metrics.map(({ label, value, note, icon: Icon, tone }) => <article key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[13px] font-medium text-slate-500">{label}</p><p className="mt-2 text-[28px] font-semibold leading-none tracking-tight text-slate-950">{loading ? <span className="inline-block h-7 w-14 animate-pulse rounded bg-slate-100" /> : value}</p></div><span className={`grid size-9 place-items-center rounded-lg ${tones[tone]}`}><Icon size={17} strokeWidth={1.9} /></span></div><p className="mt-3 text-xs text-slate-500">{note}</p></article>)}
    </section>

    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,.9fr)]">
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5"><div><h3 className="text-sm font-semibold text-slate-900">Recent leads</h3><p className="mt-1 text-xs text-slate-500">Latest records available to your account</p></div><Link href="/dashboard/leads" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800">View all <ArrowRight size={14} /></Link></header>
        {loading ? <div className="space-y-3 p-5" aria-label="Loading recent leads">{[0, 1, 2, 3].map((row) => <div key={row} className="h-11 animate-pulse rounded-lg bg-slate-50" />)}</div> : leads.length === 0 ? <div className="px-5 py-12 text-center"><span className="mx-auto grid size-10 place-items-center rounded-full bg-slate-100 text-slate-500"><UsersRound size={18} /></span><p className="mt-3 text-sm font-semibold text-slate-900">No leads to show yet</p><p className="mt-1 text-xs text-slate-500">New leads will appear here when they are added.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[580px] text-left text-sm"><thead><tr className="bg-slate-50/80 text-[10px] font-semibold uppercase tracking-[.1em] text-slate-500"><th scope="col" className="px-5 py-3">Lead</th><th scope="col" className="px-4 py-3">Course</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-5 py-3 text-right">Created</th></tr></thead><tbody className="divide-y divide-slate-100">{leads.slice(0, 7).map((lead) => <tr key={lead.id} className="transition-colors hover:bg-slate-50/70"><td className="px-5 py-3"><Link href={`/dashboard/leads/detail/${lead.id}`} className="font-medium text-slate-900 hover:text-blue-700">{lead.name}</Link><p className="mt-0.5 text-xs text-slate-500">{lead.phone || lead.email || "No contact detail"}</p></td><td className="px-4 py-3 text-xs text-slate-600">{lead.course || "—"}</td><td className="px-4 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusStyle(lead.status)}`}>{lead.status.replaceAll("_", " ")}</span></td><td className="px-5 py-3 text-right text-xs text-slate-500">{lead.createdAt ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(lead.createdAt)) : "—"}</td></tr>)}</tbody></table></div>}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-center justify-between border-b border-slate-100 px-4 py-4 sm:px-5"><div><h3 className="text-sm font-semibold text-slate-900">Upcoming follow-ups</h3><p className="mt-1 text-xs text-slate-500">Your next scheduled conversations</p></div><span className="grid size-8 place-items-center rounded-lg bg-blue-50 text-blue-700"><Clock3 size={16} /></span></header>
        {loading ? <div className="space-y-3 p-5">{[0, 1, 2].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-50" />)}</div> : upcoming.length === 0 ? <div className="px-5 py-10 text-center"><p className="text-sm font-medium text-slate-800">You’re all caught up</p><p className="mt-1 text-xs text-slate-500">No pending follow-ups in this view.</p></div> : <ul className="divide-y divide-slate-100">{upcoming.map((item) => <li key={item.id} className="flex items-center gap-3 px-4 py-3.5 sm:px-5"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600"><Clock3 size={15} /></span><div className="min-w-0 flex-1"><Link href={`/dashboard/leads/detail/${item.leadId}`} className="block truncate text-xs font-semibold text-slate-900 hover:text-blue-700">{item.lead?.name ?? "Lead"}</Link><p className="mt-1 truncate text-[11px] text-slate-500">{item.type.toLocaleLowerCase()} · {timeLabel(item.scheduledAt)}</p></div><ArrowUpRight size={15} className="shrink-0 text-slate-400" /></li>)}</ul>}
        <Link href="/dashboard/follow-ups" className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs font-semibold text-blue-700 hover:bg-slate-50 sm:px-5">Open follow-up list <ArrowRight size={14} /></Link>
      </section>

      {can("reports:read") && statusRows.length > 0 && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 xl:col-span-2"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold text-slate-900">Lead pipeline</h3><p className="mt-1 text-xs text-slate-500">Status distribution from available lead records</p></div><span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500"><ArrowDownRight size={14} />{totalLeads} total</span></div><div className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">{statusRows.map(({ status, count }) => <div key={status}><div className="mb-1.5 flex items-center justify-between gap-3 text-xs"><span className="truncate font-medium text-slate-700">{status.replaceAll("_", " ")}</span><span className="tabular-nums text-slate-500">{count}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${totalLeads ? Math.min(100, count / totalLeads * 100) : 0}%` }} /></div></div>)}</div></section>}
    </div>
  </div>;
}

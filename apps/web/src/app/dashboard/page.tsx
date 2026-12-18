"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { workspaceApi, type Lead } from "../../lib/crm-workspace";

const tiles = [
  {
    label: "Leads",
    href: "/dashboard/leads",
    permission: "leads:read",
    icon: "◉",
    color: "bg-teal-50 text-teal-700",
  },
  {
    label: "Follow-ups",
    href: "/dashboard/follow-ups",
    permission: "leads:read",
    icon: "◷",
    color: "bg-amber-50 text-amber-700",
  },
  {
    label: "Reports",
    href: "/dashboard/reports",
    permission: "reports:read",
    icon: "▥",
    color: "bg-indigo-50 text-indigo-700",
  },
  {
    label: "Team",
    href: "/dashboard/employees",
    permission: "users:manage",
    icon: "♙",
    color: "bg-sky-50 text-sky-700",
  },
];

export default function DashboardPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [stats, setStats] = useState<Record<string, unknown>>({});
  const [teamSize, setTeamSize] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const can = (permission: string) => Boolean(permissions[permission] && permissions[permission] !== "NONE");
  useEffect(() => {
    let active = true;
    workspaceApi.currentUser().then(async (profile) => {
      if (!active) return;
      const grants = profile.data?.permissions ?? {};
      setPermissions(grants);
      const [leadResult, statsResult, employeeResult] = await Promise.allSettled([
        workspaceApi.listLeads(),
        grants["reports:read"] && grants["reports:read"] !== "NONE" ? workspaceApi.leadStats() : Promise.resolve(null),
        grants["users:manage"] && grants["users:manage"] !== "NONE" ? workspaceApi.employees() : Promise.resolve(null),
      ]);
      if (!active) return;
      if (leadResult.status === "fulfilled") setLeads(Array.isArray(leadResult.value.data) ? leadResult.value.data : []);
      else setError(leadResult.reason instanceof Error ? leadResult.reason.message : "Could not load leads.");
      if (statsResult.status === "fulfilled" && statsResult.value) setStats(statsResult.value.data ?? {});
      if (employeeResult.status === "fulfilled" && employeeResult.value) setTeamSize(Array.isArray(employeeResult.value.data) ? employeeResult.value.data.length : 0);
    })
    .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load your permissions."); })
    .finally(() => { if (active) setLoading(false); });
  }, []);
  useEffect(() => {
    let active = true;
    const refreshPermissions = () => {
      void workspaceApi.currentUser().then((profile) => {
        if (active) setPermissions(profile.data?.permissions ?? {});
      }).catch(() => {});
    };
    window.addEventListener("focus", refreshPermissions);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshPermissions);
    };
  }, []);

  const statusRows = Array.isArray(stats.byStatus)
    ? (stats.byStatus as { status: string; count: number }[])
    : [];
  const newCount =
    statusRows.find((row) => row.status === "NEW")?.count ??
    leads.filter((lead) => lead.status === "NEW").length;
  const openCount =
    statusRows.reduce((sum, row) => sum + row.count, 0) || leads.length;
  const convertedCount = Number(
    (stats.summary as Record<string, unknown> | undefined)?.converted ?? 0,
  );
  return (
    <main className="mx-auto max-w-7xl p-5 md:p-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-teal-700">
            WORKSPACE OVERVIEW
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Good to see you
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Here's what's happening with your leads today.
          </p>
        </div>
        <Link
          href="/dashboard/leads"
          aria-disabled={!can("leads:create")}
          tabIndex={can("leads:create") ? 0 : -1}
          onClick={(event) => { if (!can("leads:create")) event.preventDefault(); }}
          className={`rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#126b68] ${!can("leads:create") ? "cursor-not-allowed opacity-50" : ""}`}
        >
          ＋ Add a lead
        </Link>
      </div>
      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          [
            "Open leads",
            openCount,
            "Leads available in your view",
            "◉",
            "bg-teal-50 text-teal-700",
          ],
          [
            "New leads",
            newCount,
            "Waiting for first contact",
            "✳",
            "bg-blue-50 text-blue-700",
          ],
          [
            "Converted",
            can("reports:read") ? convertedCount : "—",
            can("reports:read") ? "Leads marked as converted" : "Reports permission required",
            "↗",
            "bg-violet-50 text-violet-700",
          ],
          [
            "Team members",
            teamSize ?? "—",
            teamSize === null ? "Team count not available for your role" : "People in your organization",
            "♙",
            "bg-amber-50 text-amber-700",
          ],
        ].map(([label, value, caption, icon, color]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-slate-500">{label}</p>
                <p className="mt-3 text-3xl font-semibold">
                  {loading ? "—" : value}
                </p>
              </div>
              <span
                className={`grid size-10 place-items-center rounded-xl text-lg ${color}`}
              >
                {icon}
              </span>
            </div>
            <p className="mt-3 text-xs text-slate-500">{caption}</p>
          </div>
        ))}
      </section>
      <div className="mt-7 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="font-semibold">Recent leads</h2>
              <p className="mt-1 text-xs text-slate-500">
                The latest leads visible to your account
              </p>
            </div>
            <Link
              href="/dashboard/leads"
              className="text-sm font-medium text-teal-700 hover:underline"
            >
              View all
            </Link>
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Loading your leads…
            </div>
          ) : leads.length === 0 ? (
            <div className="p-8 text-center">
              <p className="font-medium">No leads to show yet</p>
              <p className="mt-1 text-sm text-slate-500">
                Add your first lead to get started.
              </p>
              <Link
                href="/dashboard/leads"
                className="mt-3 inline-block text-sm font-semibold text-teal-700"
              >
                Open leads
              </Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Name</th>
                    <th className="px-5 py-3 font-medium">Course</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leads.slice(0, 6).map((lead) => (
                    <tr key={lead.id}>
                      <td className="px-5 py-3">
                        <span className="font-medium">{lead.name}</span>
                        <p className="text-xs text-slate-500">
                          {lead.phone || lead.email || "No contact detail"}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {lead.course || "—"}
                      </td>
                      <td className="px-5 py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                          {lead.status.replaceAll("_", " ")}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <button
                          className="text-sm text-teal-600 underline hover:text-teal-800"
                          onClick={() => window.location.href = `/dashboard/leads/detail/${lead.id}`}
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">Your workspace</h2>
          <p className="mt-1 text-xs text-slate-500">
            Go straight to a team area
          </p>
          <div className="mt-4 space-y-2">
            {tiles.map((tile) => (
              can(tile.permission) ? <Link
                href={tile.href}
                key={tile.href}
                className="flex items-center gap-3 rounded-lg p-3 hover:bg-slate-50"
              >
                <span
                  className={`grid size-10 place-items-center rounded-lg ${tile.color}`}
                >
                  {tile.icon}
                </span>
                <span className="flex-1 text-sm font-medium">{tile.label}</span>
                <span className="text-slate-400">›</span>
              </Link> : <span
                key={tile.href}
                aria-disabled="true"
                title="Your role does not have access to this module."
                className="flex cursor-not-allowed items-center gap-3 rounded-lg p-3 opacity-50"
              ><span className={`grid size-10 place-items-center rounded-lg ${tile.color}`}>{tile.icon}</span><span className="flex-1 text-sm font-medium">{tile.label}</span><span className="text-slate-400">›</span></span>
            ))}
          </div>
          <div className="mt-5 rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-600">
            Your account only sees the records and actions allowed by its
            organization role.
          </div>
        </section>
      </div>
      <p className="mt-6 text-xs text-slate-400">
        Contacts, companies, deals, and tasks are not available yet because this
        backend has no registered endpoints for them.
      </p>
    </main>
  );
}
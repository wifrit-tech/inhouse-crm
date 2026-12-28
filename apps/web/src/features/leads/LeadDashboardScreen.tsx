"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  CircleHelp,
  Inbox,
  PhoneMissed,
  Share2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Users,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, KpiCard } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { leadsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { humanizeEnum } from "@/lib/cn";
import {
  LEAD_SOURCES,
  LEAD_VIEWS,
  dateRangeQuery,
  todayInIndia,
  type LeadDashboard,
  type LeadViewId,
} from "@/features/leads/leadViews";

type CounsellorRow = LeadDashboard["byCounsellor"][number];
type CardTone = React.ComponentProps<typeof KpiCard>["tone"];

const iconClass = "h-4 w-4";
const VIEW_CARDS: Array<{ view: LeadViewId; hint: string; tone: CardTone; icon: React.ReactNode }> = [
  { view: "UNTOUCHED", hint: "No call result or note yet", tone: "amber", icon: <Inbox className={iconClass} /> },
  { view: "NOT_PICKED", hint: "Last call was not answered", tone: "amber", icon: <PhoneMissed className={iconClass} /> },
  { view: "REMINDER_TODAY", hint: "Still to do today", tone: "sky", icon: <Bell className={iconClass} /> },
  { view: "OVERDUE", hint: "Follow-up time has passed", tone: "rose", icon: <CalendarClock className={iconClass} /> },
  { view: "INTERESTED", hint: "Status is Qualified", tone: "emerald", icon: <ThumbsUp className={iconClass} /> },
  { view: "NOT_SURE", hint: "Still deciding", tone: "amber", icon: <CircleHelp className={iconClass} /> },
  { view: "NOT_INTERESTED", hint: "Lost or invalid number", tone: "rose", icon: <ThumbsDown className={iconClass} /> },
  { view: "REGISTERED", hint: "Active student registration", tone: "emerald", icon: <CheckCircle2 className={iconClass} /> },
  { view: "CANCELLED", hint: "Registration was cancelled", tone: "rose", icon: <XCircle className={iconClass} /> },
  { view: "REFERRAL", hint: "Source is Referral", tone: "indigo", icon: <Share2 className={iconClass} /> },
];

function CountCard({ href, ...card }: React.ComponentProps<typeof KpiCard> & { href: string }) {
  return (
    <Link href={href} className="block rounded-card focus:outline-none focus:ring-2 focus:ring-brand/25 [&>div]:h-full [&>div]:transition-colors [&>div]:hover:border-indigo-200">
      <KpiCard {...card} />
    </Link>
  );
}

function BarList({ title, rows }: { title: string; rows: Array<{ label: string; count: number; href?: string }> }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-sm font-semibold text-ink">{title}</h2>
      {total === 0 ? (
        <p className="py-8 text-center text-xs text-ink-muted">No leads match these filters.</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => {
            const share = `${Math.round((r.count / total) * 100)}%`;
            const row = (
              <span title={`${r.label}: ${r.count} (${share})`} className="grid grid-cols-[7.5rem_1fr_5rem] items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-subtle">
                <span className="truncate text-xs text-ink-secondary">{r.label}</span>
                <span className="h-2.5">
                  {r.count > 0 && (
                    <span className="block h-full min-w-[3px] rounded-r bg-brand" style={{ width: `${(r.count / max) * 100}%` }} />
                  )}
                </span>
                <span className="text-right text-xs tabular-nums text-ink">
                  <span className="font-semibold">{r.count}</span> <span className="text-ink-muted">({share})</span>
                </span>
              </span>
            );
            return <li key={r.label}>{r.href ? <Link href={r.href}>{row}</Link> : row}</li>;
          })}
        </ul>
      )}
    </Card>
  );
}

/** The home page of a Lead Manager. */
export function LeadDashboardScreen() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [branchId, setBranchId] = useState("");
  const [source, setSource] = useState("");
  const [data, setData] = useState<LeadDashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    // Ignore an answer that arrives after the filters have changed again.
    let current = true;
    setLoading(true);
    leadsApi
      .dashboard({
        ...dateRangeQuery(from, to),
        ...(branchId ? { branchId } : {}),
        ...(source ? { source } : {}),
      })
      .then((res) => {
        if (!current) return;
        setData(unwrapData<LeadDashboard>(res));
        setError("");
      })
      .catch((err) => {
        if (!current) return;
        setData(null);
        setError(err instanceof Error ? err.message : "Could not load the dashboard. Please try again.");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [from, to, branchId, source, refreshKey]);

  /** Opens the lead list with the same filters, so its total matches the number clicked. */
  const listHref = (extra: Record<string, string> = {}) => {
    const filters = { from, to, branchId, source, ...extra };
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    return query.size ? `/leads?${query}` : "/leads";
  };

  const hasFilters = Boolean(from || to || branchId || source);
  const today = todayInIndia();
  const columns: Column<CounsellorRow>[] = [
    {
      key: "name",
      header: "Counsellor",
      render: (r) =>
        r.id ? (
          <Link href={listHref({ assignedToId: r.id })} className="font-medium text-brand hover:underline">{r.name}</Link>
        ) : (
          <span className="text-ink-muted">Unassigned</span>
        ),
    },
    { key: "assigned", header: "Leads", render: (r) => <span className="tabular-nums">{r.assigned}</span> },
    { key: "registered", header: "Registered", render: (r) => <span className="tabular-nums">{r.registered}</span> },
    { key: "notInterested", header: "Not Interested", render: (r) => <span className="tabular-nums">{r.notInterested}</span> },
    { key: "overdue", header: "Overdue", render: (r) => <span className="tabular-nums">{r.overdue}</span> },
  ];

  return (
    <AppShell>
      <PageHeader
        title="Lead Dashboard"
        subtitle="Click any number to open the leads behind it."
        actions={
          <Button variant="secondary" loading={loading} onClick={() => setRefreshKey((key) => key + 1)}>
            Refresh
          </Button>
        }
      />

      <Card className="mb-5 grid items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Input label="Created From" type="date" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="Created To" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} />
        <Select
          label="Branch"
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          options={[{ value: "", label: "All Branches" }, ...(data?.branches ?? []).map((b) => ({ value: b.id, label: b.name }))]}
        />
        <Select
          label="Source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          options={[{ value: "", label: "All Sources" }, ...LEAD_SOURCES]}
        />
        <Button
          variant="secondary"
          disabled={!hasFilters}
          onClick={() => {
            setFrom("");
            setTo("");
            setBranchId("");
            setSource("");
          }}
        >
          Clear Filters
        </Button>
      </Card>

      {error && (
        <Card className="mb-5 p-5">
          <p role="alert" className="text-sm text-rose-600">{error}</p>
        </Card>
      )}
      {!data && loading && <p className="py-12 text-center text-sm text-ink-muted">Loading dashboard…</p>}

      {data && (
        <div className={loading ? "space-y-5 opacity-60" : "space-y-5"}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <CountCard href={listHref()} label="Total Leads" value={data.total} icon={<Users className={iconClass} />} tone="indigo" />
            <CountCard
              href={listHref({ from: today, to: today })}
              label="New Today"
              value={data.newToday}
              icon={<Sparkles className={iconClass} />}
              tone="sky"
            />
            {VIEW_CARDS.map(({ view, ...card }) => (
              <CountCard key={view} href={listHref({ view })} label={LEAD_VIEWS[view]} value={data.views[view]} {...card} />
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <BarList
              title="Leads by Status"
              rows={data.byStatus.map((s) => ({ label: humanizeEnum(s.status), count: s.count, href: listHref({ status: s.status }) }))}
            />
            <BarList
              title="Leads by Source"
              rows={data.bySource.map((s) => ({
                label: LEAD_SOURCES.find((o) => o.value === s.source)?.label ?? "Not specified",
                count: s.count,
                ...(s.source === "UNSPECIFIED" ? {} : { href: listHref({ source: s.source }) }),
              }))}
            />
          </div>

          <div>
            <h2 className="mb-3 text-sm font-semibold text-ink">Counsellor Performance</h2>
            <DataTable
              columns={columns}
              rows={data.byCounsellor}
              rowKey={(r) => r.id ?? "unassigned"}
              emptyTitle="No leads found"
              emptyDescription="Change the filters to see counsellor numbers."
            />
          </div>
        </div>
      )}
    </AppShell>
  );
}

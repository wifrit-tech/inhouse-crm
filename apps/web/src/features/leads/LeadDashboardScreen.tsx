"use client";

import React, { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CalendarClock,
  CircleHelp,
  Inbox,
  PhoneMissed,
  Share2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, KpiCard } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { leadsApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { humanizeEnum } from "@/lib/cn";
import {
  LEAD_SOURCES,
  LEAD_VIEWS,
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
  { view: "INTERESTED", hint: "Status is Qualified", tone: "emerald", icon: <ThumbsUp className={iconClass} /> },
  { view: "NOT_SURE", hint: "Still deciding", tone: "amber", icon: <CircleHelp className={iconClass} /> },
  { view: "NOT_INTERESTED", hint: "Lost or invalid number", tone: "rose", icon: <ThumbsDown className={iconClass} /> },
  { view: "REFERRAL", hint: "Source is Referral", tone: "indigo", icon: <Share2 className={iconClass} /> },
];

function CountCard({ href, ...card }: React.ComponentProps<typeof KpiCard> & { href: string }) {
  return (
    <Link href={href} className="block rounded-card focus:outline-none focus:ring-2 focus:ring-brand/25 [&>div]:h-full [&>div]:transition-colors [&>div]:hover:border-indigo-200">
      <KpiCard {...card} />
    </Link>
  );
}

// Neighbouring colours stay distinguishable for colour-blind users, so keep this order.
const STATUS_COLORS: Record<string, string> = {
  NEW: "#257de0",
  CONTACTED: "#f47230",
  QUALIFIED: "#00b894",
  FOLLOW_UP: "#f2a600",
  INVALID: "#ee7fac",
  CONVERTED: "#008a17",
  LOST: "#6a4ce2",
  NOT_SURE: "#ec4647",
};

/** A round, whole-number gap between grid lines that needs at most four of them. */
function gridStep(max: number) {
  let unit = 1;
  while (true) {
    for (const step of [unit, unit * 2, unit * 5]) if (step * 4 >= max) return step;
    unit *= 10;
  }
}

function StatusChart({ rows }: { rows: Array<{ status: string; count: number; href: string }> }) {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGrown(true), 50);
    return () => clearTimeout(timer);
  }, []);

  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const max = Math.max(1, ...rows.map((r) => r.count));
  const step = gridStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);

  return (
    <Card className="min-w-0 p-5">
      <h2 className="text-sm font-semibold text-ink">Leads by Status</h2>
      {total === 0 ? (
        <p className="py-8 text-center text-xs text-ink-muted">No leads yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[30rem] pl-8 pt-16">
            <div className="relative h-52">
              {ticks.map((tick) => (
                <div key={tick} aria-hidden="true" className="absolute inset-x-0 border-t border-borderline" style={{ bottom: `${(tick / top) * 100}%` }}>
                  <span className="absolute -left-8 -top-2 w-6 text-right text-[11px] tabular-nums text-ink-secondary">{tick}</span>
                </div>
              ))}
              <ul className="absolute inset-0 flex">
                {rows.map((r, index) => {
                  const label = humanizeEnum(r.status);
                  const share = `${Math.round((r.count / total) * 100)}%`;
                  const height = grown ? `${(r.count / top) * 100}%` : "0%";
                  const tooltipSide = index === 0 ? "left-0" : index === rows.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2";
                  return (
                    <li key={r.status} className="h-full min-w-0 flex-1">
                      <Link
                        href={r.href}
                        aria-label={`${label}: ${r.count} leads (${share})`}
                        className="group relative block h-full rounded-t-lg transition-colors hover:bg-subtle/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                      >
                        <span
                          className="absolute bottom-0 left-1/2 w-8 -translate-x-1/2 rounded-t transition-[height,filter] duration-700 ease-out group-hover:brightness-110 motion-reduce:transition-none"
                          style={{ height, minHeight: r.count > 0 ? 3 : 0, backgroundColor: STATUS_COLORS[r.status] ?? "#64748B" }}
                        />
                        <span
                          className="absolute inset-x-0 pb-1 text-center leading-tight transition-[bottom] duration-700 ease-out motion-reduce:transition-none"
                          style={{ bottom: height }}
                        >
                          <span className="block text-sm font-semibold tabular-nums text-ink">{r.count}</span>
                          <span className="block text-[11px] tabular-nums text-ink-secondary">{share}</span>
                          <span
                            className={`pointer-events-none absolute bottom-full z-10 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white opacity-0 shadow-floating transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 ${tooltipSide}`}
                          >
                            {label}: <span className="font-semibold">{r.count}</span> ({share})
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div aria-hidden="true" className="flex pt-2">
              {rows.map((r) => (
                <span key={r.status} className="min-w-0 flex-1 text-center text-[11px] text-ink-secondary">{humanizeEnum(r.status)}</span>
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

const SOURCE_COLORS: Record<string, string> = {
  MANUAL: "#257de0",
  WEBSITE: "#f47230",
  ADS: "#00b894",
  WHATSAPP: "#f2a600",
  META_ADS: "#ee7fac",
  REFERRAL: "#008a17",
  OTHER: "#6a4ce2",
  YOUTUBE: "#e34948",
  INSTAGRAM: "#a8327e",
  FACEBOOK: "#1899b0",
};
const SOURCE_ORDER = Object.keys(SOURCE_COLORS);
const sourceRank = (source: string) => (SOURCE_ORDER.includes(source) ? SOURCE_ORDER.indexOf(source) : SOURCE_ORDER.length);

const RING_RADIUS = 76;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function SourceChart({ rows }: { rows: Array<{ source: string; label: string; count: number; href?: string }> }) {
  const router = useRouter();
  const [active, setActive] = useState<string | null>(null);
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGrown(true), 50);
    return () => clearTimeout(timer);
  }, []);

  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const shareOf = (count: number) => `${Math.round((count / total) * 100)}%`;
  // A fixed order keeps each source in the same place when the counts change.
  const ordered = [...rows].sort((a, b) => sourceRank(a.source) - sourceRank(b.source));
  const gap = rows.filter((r) => r.count > 0).length > 1 ? 3 : 0;
  let before = 0;
  const slices = ordered.map((r) => {
    const start = total ? (before / total) * RING_LENGTH : 0;
    before += r.count;
    const length = total ? (r.count / total) * RING_LENGTH : 0;
    return { ...r, color: SOURCE_COLORS[r.source] ?? "#64748B", start, length: Math.max(length - gap, 1) };
  });
  const shown = slices.find((s) => s.source === active);

  return (
    <Card className="min-w-0 p-5">
      <h2 className="mb-4 text-sm font-semibold text-ink">Leads by Source</h2>
      {total === 0 ? (
        <p className="py-8 text-center text-xs text-ink-muted">No leads yet.</p>
      ) : (
        <div className="flex flex-col items-center gap-6 sm:flex-row" onMouseLeave={() => setActive(null)}>
          <div className="relative h-52 w-52 shrink-0">
            {/* The list beside the ring gives the same numbers and links to keyboard and screen reader users. */}
            <svg viewBox="0 0 200 200" aria-hidden="true" className="h-full w-full -rotate-90">
              <circle cx="100" cy="100" r={RING_RADIUS} fill="none" strokeWidth="24" className="stroke-subtle" />
              {slices.filter((s) => s.count > 0).map((s) => (
                <circle
                  key={s.source}
                  cx="100"
                  cy="100"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={active === s.source ? 30 : 24}
                  strokeDasharray={`${grown ? s.length : 0} ${RING_LENGTH}`}
                  strokeDashoffset={-s.start}
                  opacity={shown && active !== s.source ? 0.35 : 1}
                  pointerEvents="stroke"
                  className={`transition-all duration-500 ease-out motion-reduce:transition-none ${s.href ? "cursor-pointer" : ""}`}
                  onMouseEnter={() => setActive(s.source)}
                  onClick={() => s.href && router.push(s.href)}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
              <span className="text-3xl font-semibold text-ink">{shown ? shown.count : total}</span>
              <span className="text-xs text-ink-secondary">{shown ? `${shown.label} (${shareOf(shown.count)})` : "Total Leads"}</span>
            </div>
          </div>
          <ul className="w-full min-w-0 flex-1 space-y-0.5">
            {slices.map((s) => {
              const row = (
                <span className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs transition-colors ${active === s.source ? "bg-subtle" : ""}`}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className="min-w-0 flex-1 truncate text-ink-secondary">{s.label}</span>
                  <span className="font-semibold tabular-nums text-ink">{s.count}</span>
                  <span className="w-9 text-right tabular-nums text-ink-secondary">{shareOf(s.count)}</span>
                </span>
              );
              return (
                <li key={s.source} onMouseEnter={() => setActive(s.source)}>
                  {s.href ? (
                    <Link
                      href={s.href}
                      onFocus={() => setActive(s.source)}
                      onBlur={() => setActive(null)}
                      className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                    >
                      {row}
                    </Link>
                  ) : (
                    row
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** The home page of a Lead Manager. */
export function LeadDashboardScreen() {
  const [data, setData] = useState<LeadDashboard | null>(null);
  const [followUps, setFollowUps] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    // Ignore an answer that arrives after a newer refresh or after leaving the page.
    let current = true;
    setLoading(true);
    leadsApi
      .dashboard()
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
    // The same list as the All tab of the Follow-ups page, so the numbers match.
    leadsApi
      .listAllFollowUps({ page: 1, limit: 1 })
      .then((res) => {
        const total = unwrapList(res).meta?.total;
        if (current) setFollowUps(total === undefined ? null : Number(total));
      })
      .catch(() => {
        if (current) setFollowUps(null);
      });
    return () => {
      current = false;
    };
  }, [refreshKey]);

  /** Opens the lead list for a count, so its total matches the number clicked. */
  const listHref = (extra: Record<string, string> = {}) => {
    const query = new URLSearchParams(extra);
    return query.size ? `/leads?${query}` : "/leads";
  };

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
              <Fragment key={view}>
                <CountCard href={listHref({ view })} label={LEAD_VIEWS[view]} value={data.views[view]} {...card} />
                {view === "REMINDER_TODAY" && (
                  <CountCard href="/follow-ups" label="Follow Ups" value={followUps ?? "—"} hint="All follow-ups" icon={<CalendarClock className={iconClass} />} tone="rose" />
                )}
              </Fragment>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <StatusChart rows={data.byStatus.map((s) => ({ ...s, href: listHref({ status: s.status }) }))} />
            <SourceChart
              rows={data.bySource.map((s) => ({
                source: s.source,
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
              emptyDescription="Counsellor numbers appear here once leads are added."
            />
          </div>
        </div>
      )}
    </AppShell>
  );
}

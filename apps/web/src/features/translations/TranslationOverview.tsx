"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, FileText, RefreshCw, Send, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, KpiCard } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { CollegeTypeBadge } from "@/features/colleges/CollegeTypeBadge";
import { translationsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { momentText, sendLink, type TranslationStatus, type TranslationSummary } from "./types";

const CARDS: Array<{ key: "eligible" | "pending" | "applied" | "received"; label: string; hint: string; status?: TranslationStatus; tone: "indigo" | "emerald" | "amber" | "sky"; icon: React.ReactNode }> = [
  { key: "eligible", label: "Total Eligible", hint: "Paid students with a college", tone: "indigo", icon: <Users className="h-4 w-4" /> },
  { key: "applied", label: "Applied", hint: "With a translator now", status: "APPLIED", tone: "emerald", icon: <CheckCircle2 className="h-4 w-4" /> },
  { key: "pending", label: "Pending Apply", hint: "Not sent yet", status: "PENDING", tone: "amber", icon: <Clock className="h-4 w-4" /> },
  { key: "received", label: "Received", hint: "Translation is back", status: "RECEIVED", tone: "sky", icon: <FileText className="h-4 w-4" /> },
];

const daysWaiting = (since: string | null) => {
  if (!since) return "—";
  const days = Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000);
  return days < 1 ? "Today" : `${days} ${days === 1 ? "day" : "days"}`;
};

const nameLink = (href: string, name: string) => <Link href={href} className="font-medium text-brand hover:underline">{name}</Link>;

const translatorColumns: Column<TranslationSummary["translators"][number]>[] = [
  { key: "name", header: "Translator", render: (r) => nameLink(sendLink({ translator: r.id }), r.name) },
  { key: "applied", header: "With Them", render: (r) => r.applied },
  { key: "received", header: "Received", render: (r) => r.received },
  { key: "oldest", header: "Longest Wait", render: (r) => daysWaiting(r.oldestAppliedAt) },
];
const collegeColumns: Column<TranslationSummary["colleges"][number]>[] = [
  { key: "name", header: "College", render: (r) => nameLink(sendLink({ college: r.id }), r.name) },
  { key: "type", header: "Type", render: (r) => <CollegeTypeBadge type={r.collegeType} /> },
  { key: "pending", header: "Pending", render: (r) => r.pending },
  { key: "applied", header: "Applied", render: (r) => r.applied },
  { key: "received", header: "Received", render: (r) => r.received },
  { key: "eligible", header: "Total", render: (r) => r.eligible },
];

const CHANGES = {
  APPLIED: { label: "Applied", tone: "emerald" },
  RECEIVED: { label: "Received", tone: "sky" },
  UNDONE: { label: "Undone", tone: "slate" },
} as const;

export function TranslationOverview() {
  const toast = useToast();
  const [summary, setSummary] = useState<TranslationSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind !== "background") setLoading(true);
    try {
      const data = unwrapData<TranslationSummary>(await translationsApi.summary());
      if (run.isCurrent()) setSummary(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the overview", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [toast]);
  const reload = useLiveData(load);
  const first = loading && !summary;

  return (
    <>
      <PageHeader
        title="Document Translation"
        subtitle="Where every student's documents are, from pending to received."
        actions={
          <>
            <Button variant="secondary" loading={loading} icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()}>Refresh</Button>
            <Link href={sendLink({ status: "PENDING" })} className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand px-3.5 text-sm font-medium text-white shadow-sm hover:bg-brand-hover">
              <Send className="h-4 w-4" /> Send to Translation
            </Link>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {CARDS.map(({ key, label, hint, status, tone, icon }) => (
          <Link key={key} href={sendLink(status ? { status } : {})} className="rounded-card transition hover:shadow-floating focus:outline-none focus:ring-2 focus:ring-brand/25">
            <KpiCard label={label} value={summary?.[key] ?? "—"} hint={hint} tone={tone} icon={icon} />
          </Link>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <section className="min-w-0 space-y-5 xl:col-span-2">
          <div>
            <h2 className="mb-2 text-sm font-semibold text-ink">Colleges with the most pending</h2>
            <DataTable columns={collegeColumns} rows={summary?.colleges ?? []} rowKey={({ id }) => id} loading={first} emptyTitle="No eligible students yet" emptyDescription="Paid students with a college application appear here." />
          </div>
          <div>
            <h2 className="mb-2 text-sm font-semibold text-ink">Translators</h2>
            <DataTable columns={translatorColumns} rows={summary?.translators ?? []} rowKey={({ id }) => id} loading={first} emptyTitle="Nothing sent yet" emptyDescription="Translators appear here after the first student is sent." />
          </div>
        </section>
        <section className="min-w-0">
          <h2 className="mb-2 text-sm font-semibold text-ink">Recent activity</h2>
          <Card className="divide-y divide-borderline">
            {summary?.activity.map(({ id, change, student, actor, createdAt }) => (
              <div key={id} className="flex items-start justify-between gap-3 p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{student?.fullName ?? "Student"}</p>
                  <p className="text-xs text-ink-muted">{[student?.registrationId, actor && `by ${actor}`].filter(Boolean).join(" · ")}</p>
                  <p className="text-xs text-ink-muted">{momentText(createdAt)}</p>
                </div>
                <Badge tone={CHANGES[change].tone}>{CHANGES[change].label}</Badge>
              </div>
            ))}
            {!summary?.activity.length && <p className="p-6 text-center text-xs text-ink-muted">{first ? "Loading…" : "No activity yet."}</p>}
          </Card>
        </section>
      </div>
    </>
  );
}

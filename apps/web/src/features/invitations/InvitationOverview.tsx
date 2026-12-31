"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { Clock, FileCheck2, RefreshCw, Send, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, KpiCard } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { momentText } from "@/features/translations/types";
import { invitationsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { applyLink, STATUS_LABELS, STATUS_TONES, type InvitationStatus, type InvitationSummary } from "./types";

const COLLEGES_SHOWN = 10;
const CARDS: Array<{ key: "eligible" | "pending" | "requested" | "received"; label: string; hint: string; status?: InvitationStatus; tone: "indigo" | "emerald" | "amber" | "sky"; icon: React.ReactNode }> = [
  { key: "eligible", label: "Total Eligible", hint: "Exam completed", tone: "indigo", icon: <Users className="h-4 w-4" /> },
  { key: "pending", label: "Pending", hint: "Not requested yet", status: "PENDING", tone: "amber", icon: <Clock className="h-4 w-4" /> },
  { key: "requested", label: "Request Sent", hint: "Waiting for the college", status: "REQUESTED", tone: "sky", icon: <Send className="h-4 w-4" /> },
  { key: "received", label: "Received", hint: "Invitation is here", status: "RECEIVED", tone: "emerald", icon: <FileCheck2 className="h-4 w-4" /> },
];

const daysWaiting = (since: string | null) => {
  if (!since) return "—";
  const days = Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000);
  return days < 1 ? "Today" : `${days} ${days === 1 ? "day" : "days"}`;
};

const collegeColumns: Column<InvitationSummary["colleges"][number]>[] = [
  { key: "name", header: "College", render: (r) => <Link href={applyLink({ college: r.id })} className="font-medium text-brand hover:underline">{r.name}</Link> },
  { key: "pending", header: "Pending", render: (r) => r.pending },
  { key: "requested", header: "Request Sent", render: (r) => r.requested },
  { key: "received", header: "Received", render: (r) => r.received },
  { key: "eligible", header: "Total", render: (r) => r.eligible },
  { key: "oldest", header: "Longest Wait", className: "whitespace-nowrap", render: (r) => daysWaiting(r.oldestRequestedAt) },
];
const waitingColumns: Column<InvitationSummary["waiting"][number]>[] = [
  { key: "fullName", header: "Student", render: (r) => <div><p className="font-medium text-ink">{r.fullName}</p><p className="font-mono text-xs text-ink-muted">{r.registrationId}</p></div> },
  { key: "college", header: "College", render: (r) => r.college },
  { key: "requested", header: "Requested On", className: "whitespace-nowrap", render: (r) => momentText(r.statusAt) || "—" },
  { key: "waiting", header: "Waiting", className: "whitespace-nowrap", render: (r) => daysWaiting(r.statusAt) },
];

export function InvitationOverview() {
  const toast = useToast();
  const [summary, setSummary] = useState<InvitationSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind !== "background") setLoading(true);
    try {
      const data = unwrapData<InvitationSummary>(await invitationsApi.summary());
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
        title="Invitation"
        subtitle="Where every student's invitation is, from pending to received."
        actions={
          <>
            <Button variant="secondary" loading={loading} icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()}>Refresh</Button>
            <Link href={applyLink({ status: "PENDING" })} className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand px-3.5 text-sm font-medium text-white shadow-sm hover:bg-brand-hover">
              <Send className="h-4 w-4" /> Apply for Invitation
            </Link>
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {CARDS.map(({ key, label, hint, status, tone, icon }) => (
          <Link key={key} href={applyLink(status ? { status } : {})} className="rounded-card transition hover:shadow-floating focus:outline-none focus:ring-2 focus:ring-brand/25">
            <KpiCard label={label} value={summary?.[key] ?? "—"} hint={hint} tone={tone} icon={icon} />
          </Link>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <section className="min-w-0 space-y-5 xl:col-span-2">
          <div>
            <h2 className="mb-2 text-sm font-semibold text-ink">Colleges with the most pending</h2>
            <DataTable columns={collegeColumns} rows={summary?.colleges.slice(0, COLLEGES_SHOWN) ?? []} rowKey={({ id }) => id} loading={first} emptyTitle="No eligible students yet" emptyDescription="Students appear here when their exam is marked Passed." />
          </div>
          <div>
            <h2 className="mb-2 text-sm font-semibold text-ink">Waiting longest for the college</h2>
            <DataTable columns={waitingColumns} rows={summary?.waiting ?? []} rowKey={({ applicationId }) => applicationId} loading={first} emptyTitle="No open requests" emptyDescription="Students marked Request Sent appear here." />
          </div>
        </section>
        <section className="min-w-0">
          <h2 className="mb-2 text-sm font-semibold text-ink">Recent activity</h2>
          <Card className="divide-y divide-borderline">
            {summary?.activity.map(({ id, status, rejected, student, actor, createdAt }) => (
              <div key={id} className="flex items-start justify-between gap-3 p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{student.fullName}</p>
                  <p className="text-xs text-ink-muted">{student.registrationId} · by {actor}</p>
                  <p className="text-xs text-ink-muted">{momentText(createdAt)}</p>
                </div>
                <Badge tone={rejected ? "rose" : STATUS_TONES[status]}>{rejected ? "Refused" : STATUS_LABELS[status]}</Badge>
              </div>
            ))}
            {!summary?.activity.length && <p className="p-6 text-center text-xs text-ink-muted">{first ? "Loading…" : "No activity yet."}</p>}
          </Card>
        </section>
      </div>
    </>
  );
}

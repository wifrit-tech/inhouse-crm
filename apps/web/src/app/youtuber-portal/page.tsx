"use client";

import Link from "next/link";
import { CheckCircle2, Clock, ThumbsDown, Users } from "lucide-react";
import { KpiCard } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";
import { LoadState, leadColumns, useYouTuberDashboard } from "./dashboard-data";

export default function YouTuberDashboardPage() {
  const { data, loading, error, reload } = useYouTuberDashboard();
  if (!data) return <LoadState error={error} onRetry={reload} />;

  const { profile, counts, leads } = data;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-ink">Welcome, {profile.name}</h1>
        <p className="mt-1 text-sm text-ink-secondary">See how the students credited to you are progressing.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Students" value={counts.total} icon={<Users className="h-4 w-4" />} tone="indigo" />
        <KpiCard label="In Progress" value={counts.inProgress} icon={<Clock className="h-4 w-4" />} tone="amber" />
        <KpiCard label="Registered" value={counts.registered} icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" />
        <KpiCard label="Not Interested" value={counts.notInterested} icon={<ThumbsDown className="h-4 w-4" />} tone="rose" />
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink">Recent Students</h2>
          <Link href="/youtuber-portal/students" className="text-sm font-medium text-brand hover:underline">View all</Link>
        </div>
        <DataTable
          columns={leadColumns}
          rows={leads}
          rowKey={(r) => r.id}
          loading={loading}
          emptyTitle="No students yet"
          emptyDescription="Students credited to you will appear here."
        />
      </section>
    </div>
  );
}

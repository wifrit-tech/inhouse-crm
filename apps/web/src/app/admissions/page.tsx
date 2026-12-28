"use client";

import React, { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, CheckCircle2, Clock, GraduationCap } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, KpiCard } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { admissionsApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { collegeSlugs } from "@/features/admissions/college-slugs";
import type { CollegeRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export default function AdmissionsOverviewPage() {
  const [overview, setOverview] = useState<Record<string, number>>({});
  const [colleges, setColleges] = useState<CollegeRecord[]>([]);
  const slugs = useMemo(() => collegeSlugs(colleges), [colleges]);

  useLiveData(useCallback(async (run: LiveRun) => {
    const overviewLoad = admissionsApi
      .overview()
      .then((res) => {
        if (!run.isCurrent()) return;
        const o = unwrapData<Record<string, unknown>>(res) || {};
        setOverview({ total: Number(o.total || 0), ...(o.statusSummary as Record<string, number> | undefined) });
      })
      .catch(() => {});
    const collegesLoad = admissionsApi
      .colleges()
      .then((res) => { if (run.isCurrent()) setColleges(unwrapList<CollegeRecord>(res).items); })
      .catch(() => {});
    await Promise.all([overviewLoad, collegesLoad]);
  }, []));

  return (
    <AppShell>
      <PageHeader
        title="Admissions Overview"
        subtitle="Monitor college funnels, pending reviews, and issued admission letters."
        actions={
          <Link href="/admissions/applications">
            <Button icon={<ArrowRight className="h-4 w-4" />}>View Applications</Button>
          </Link>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Total Applications" value={overview.totalApplications ?? overview.total ?? 0} icon={<GraduationCap className="h-4 w-4" />} tone="indigo" />
        <KpiCard label="Under Review" value={overview.underReview ?? 0} icon={<Clock className="h-4 w-4" />} tone="amber" />
        <KpiCard label="Letters Received" value={overview.letterReceived ?? 0} icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" />
        <KpiCard label="Assigned Colleges" value={colleges.length} icon={<Building2 className="h-4 w-4" />} tone="sky" />
      </div>

      <h2 className="mb-3 text-sm font-semibold text-ink">Assigned Colleges</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {colleges.map((c) => (
          <Card key={c.id} className="p-4">
            <p className="text-sm font-semibold text-ink">{c.name}</p>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {[c.city, c.country].filter(Boolean).join(", ") || "—"}
            </p>
            <Link
              href={`/admissions/applications?college=${slugs.get(c.id)}`}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
            >
              Open applications <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Card>
        ))}
        {colleges.length === 0 && (
          <Card className="col-span-full p-8 text-center text-xs text-ink-muted">
            No assigned colleges found for this account.
          </Card>
        )}
      </div>
    </AppShell>
  );
}

"use client";

import { useCallback, useState } from "react";
import { CheckCircle2, Clock3, FileText, GraduationCap } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { KpiCard } from "@/components/ui/Card";
import { admissionsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { AdmissionApplicationsTable } from "@/features/admissions/AdmissionApplicationsTable";

type Overview = { totalApplications: number; underReview: number; letterReceived: number; pendingDocs: number };

export default function AdmissionPortalDashboardPage() {
  const [overview, setOverview] = useState<Overview>({ totalApplications: 0, underReview: 0, letterReceived: 0, pendingDocs: 0 });
  useLiveData(useCallback((run: LiveRun) =>
    admissionsApi.portalOverview().then((res) => {
      if (!run.isCurrent()) return;
      const value = unwrapData<Partial<Overview>>(res) || {};
      setOverview({ totalApplications: Number(value.totalApplications || 0), underReview: Number(value.underReview || 0), letterReceived: Number(value.letterReceived || 0), pendingDocs: Number(value.pendingDocs || 0) });
    }).catch(() => undefined), []));

  return <>
    <PageHeader title="Admission Dashboard" subtitle="Review your assigned student applications and college decisions." />
    <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard label="Total Applications" value={overview.totalApplications} icon={<GraduationCap className="h-4 w-4" />} tone="indigo" />
      <KpiCard label="Under College Review" value={overview.underReview} icon={<Clock3 className="h-4 w-4" />} tone="amber" />
      <KpiCard label="Admission Letters Received" value={overview.letterReceived} icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" />
      <KpiCard label="Pending Docs" value={overview.pendingDocs} icon={<FileText className="h-4 w-4" />} tone="sky" />
    </div>
    <h2 className="mb-3 text-sm font-semibold text-ink">Applications</h2>
    <AdmissionApplicationsTable pageSize={20} />
  </>;
}

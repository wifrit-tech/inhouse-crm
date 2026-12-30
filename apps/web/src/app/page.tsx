"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  Handshake,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, KpiCard } from "@/components/ui/Card";
import { useAuth } from "@/components/AuthProvider";
import { admissionsApi, leadsApi, paymentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { LeadDashboardScreen } from "@/features/leads/LeadDashboardScreen";
import { canOpenPath, hasAnyPermission, isLeadManager } from "@/lib/nav-access";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export default function DashboardPage() {
  const auth = useAuth();
  const { session } = auth;
  const opensLeadDashboard = isLeadManager(session) && hasAnyPermission(auth, ["reports:read"]);
  const showLeadStats = hasAnyPermission(auth, ["reports:read"]);
  const showApplications = canOpenPath(auth, "/admissions");
  const showPayments = canOpenPath(auth, "/payments");
  const [leadStats, setLeadStats] = useState<Record<string, number>>({});
  const [admOverview, setAdmOverview] = useState<Record<string, number>>({});
  const [payCounts, setPayCounts] = useState<Record<string, number>>({});

  useLiveData(useCallback(async (run: LiveRun) => {
    const loads: Array<Promise<unknown>> = [];
    if (showLeadStats) {
      loads.push(leadsApi
        .stats()
        .then((res) => {
          if (!run.isCurrent()) return;
          const s = unwrapData<Record<string, unknown>>(res) || {};
          setLeadStats((s.summary as Record<string, number>) || (s as Record<string, number>));
        })
        .catch(() => {}));
    }
    if (showApplications) {
      loads.push(admissionsApi
        .overview()
        .then((res) => {
          if (!run.isCurrent()) return;
          const o = unwrapData<Record<string, unknown>>(res) || {};
          setAdmOverview({ total: Number(o.total || 0), ...(o.statusSummary as Record<string, number> | undefined) });
        })
        .catch(() => {}));
    }
    if (showPayments) {
      loads.push(paymentsApi
        .counts()
        .then((res) => { if (run.isCurrent()) setPayCounts(unwrapData<Record<string, number>>(res) || {}); })
        .catch(() => {}));
    }
    await Promise.all(loads);
  }, [showApplications, showLeadStats, showPayments]), Boolean(session) && !opensLeadDashboard);

  const modules = [
    {
      title: "CRM & Leads",
      desc: "Manage leads, bulk assign, follow-up timelines, CSV import wizard, and student registration.",
      href: "/leads",
      icon: <Users className="h-5 w-5 text-indigo-600" />,
      bg: "bg-indigo-50",
    },
    {
      title: "Follow-ups",
      desc: "Review scheduled and overdue calls, reschedule, or mark outcomes.",
      href: "/follow-ups",
      icon: <CalendarClock className="h-5 w-5 text-sky-600" />,
      bg: "bg-sky-50",
    },
    {
      title: "Admissions",
      desc: "Track applications, review documents, update exams, visa, invitation letters & flight tickets.",
      href: "/admissions",
      icon: <GraduationCap className="h-5 w-5 text-emerald-600" />,
      bg: "bg-emerald-50",
    },
    {
      title: "Agents & Students",
      desc: "Manage partner agents, agent student imports, and side-by-side duplicate reviews.",
      href: "/agents",
      icon: <Handshake className="h-5 w-5 text-amber-600" />,
      bg: "bg-amber-50",
    },
    {
      title: "Payments Queue",
      desc: "Inspect submitted payment proofs side-by-side and verify or reject with remarks.",
      href: "/payments",
      icon: <CreditCard className="h-5 w-5 text-rose-600" />,
      bg: "bg-rose-50",
    },
    {
      title: "Lead CSV Import",
      desc: "4-step guided wizard: Upload CSV, map columns, preview validation & confirm import.",
      href: "/leads/import",
      icon: <FileSpreadsheet className="h-5 w-5 text-indigo-600" />,
      bg: "bg-indigo-50",
    },
  ].filter((m) => canOpenPath(auth, m.href));

  if (opensLeadDashboard) return <LeadDashboardScreen />;

  return (
    <AppShell>
      <PageHeader
        title={`Welcome back${session?.user.name ? `, ${session.user.name.split(" ")[0]}` : ""}`}
        subtitle="Here is a live overview of your CRM, admissions, and payment queues."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {showLeadStats && <KpiCard
          label="Total Leads"
          value={leadStats.totalLeads ?? leadStats.total ?? 0}
          hint="Across assigned scope"
          icon={<Users className="h-4 w-4" />}
          tone="indigo"
        />}
        {showLeadStats && <KpiCard
          label="Follow-ups Due"
          value={leadStats.followUpsDueToday ?? leadStats.followUpsDue ?? leadStats.overdueFollowUps ?? 0}
          hint="Scheduled & overdue"
          icon={<CalendarClock className="h-4 w-4" />}
          tone="sky"
        />}
        {showApplications && <KpiCard
          label="Active Applications"
          value={admOverview.total ?? 0}
          hint="Admissions pipeline"
          icon={<GraduationCap className="h-4 w-4" />}
          tone="emerald"
        />}
        {showPayments && <KpiCard
          label="Pending Payments"
          value={payCounts.pending ?? payCounts.PENDING ?? 0}
          hint="Awaiting verification"
          icon={<CreditCard className="h-4 w-4" />}
          tone="amber"
        />}
      </div>

      <h2 className="mb-3 text-sm font-semibold text-ink">Workspace Modules</h2>
      {modules.length === 0 && (
        <p className="text-sm text-ink-secondary">
          No modules are available to you yet. Ask your organization admin for access.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((m) => (
          <Link key={m.href} href={m.href} className="group">
            <Card className="flex h-full flex-col justify-between p-5 transition-all hover:border-indigo-200 hover:shadow-floating">
              <div>
                <div className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl ${m.bg}`}>
                  {m.icon}
                </div>
                <h3 className="text-sm font-semibold text-ink">{m.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{m.desc}</p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-brand group-hover:translate-x-0.5 transition-transform">
                Open module <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </AppShell>
  );
}

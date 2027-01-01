"use client";

import { useCallback, useState } from "react";
import { StatusBadge } from "@/components/ui/Badge";
import { KpiCard } from "@/components/ui/Card";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/ToastProvider";
import { orgApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { optionName, useLeadOptions } from "@/features/leads/leadOptions";
import { formatDate } from "@/lib/cn";
import type { EmployeeSummary, ManagedEmployee } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { errorText, userTypeName } from "./employee-labels";

const LEAD_STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "NOT_SURE", "FOLLOW_UP", "CONVERTED", "LOST", "INVALID"];

/** A read-only summary. It never signs in as the employee. */
export function EmployeeDashboardDrawer({ employee, onClose }: { employee: ManagedEmployee; onClose: () => void }) {
  const toast = useToast();
  const [summary, setSummary] = useState<EmployeeSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const lists = useLeadOptions();

  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<EmployeeSummary>(await orgApi.employeeSummary(employee.id));
      if (!run.isCurrent()) return;
      setSummary(data);
      setFailed(false);
    } catch (error) {
      if (run.kind === "background" || !run.isCurrent()) return;
      setFailed(true);
      toast.error("Could not load the dashboard", errorText(error));
    }
  }, [employee.id, toast]);
  useLiveData(load);

  const profile = summary?.employee;
  return (
    <Drawer
      open
      onClose={onClose}
      title={employee.name}
      subtitle={`${employee.employeeNumber ? `ID ${employee.employeeNumber} • ` : ""}${userTypeName(employee)} • View only`}
      headerExtra={<StatusBadge status={(profile ?? employee).status === "DISABLED" ? "INACTIVE" : (profile ?? employee).status} />}
    >
      {!summary || !profile ? (
        <p className="py-12 text-center text-sm text-ink-secondary">{failed ? "The dashboard could not be loaded. Close it and try again." : "Loading…"}</p>
      ) : (
        <div className="space-y-6">
          <section className="grid gap-3 sm:grid-cols-2">
            {[
              ["Designation", profile.designation],
              ["Username", profile.email],
              ["Mobile", profile.phone],
              ["Branch", profile.branches.map(({ name }) => name).join(", ")],
              ["Added on", formatDate(profile.createdAt)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-borderline bg-slate-50/70 p-3">
                <p className="text-[11px] font-medium text-ink-muted">{label}</p>
                <p className="mt-0.5 break-words text-sm font-medium text-ink">{value || "—"}</p>
              </div>
            ))}
          </section>

          {summary.leads && summary.followUps ? (
            <>
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-ink">Assigned Leads</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <KpiCard label="Total" value={summary.leads.total} />
                  {LEAD_STATUSES.map((status) => <KpiCard key={status} label={optionName(lists?.statuses, status)} value={summary.leads!.byStatus[status] ?? 0} />)}
                </div>
              </section>
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-ink">Follow-ups</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <KpiCard label="Pending" value={summary.followUps.pending} />
                  <KpiCard label="Due Today" value={summary.followUps.dueToday} />
                  <KpiCard label="Overdue" value={summary.followUps.overdue} />
                  <KpiCard label="Completed" value={summary.followUps.completed} />
                </div>
              </section>
            </>
          ) : (
            <p className="text-xs text-ink-muted">Lead and follow-up figures are shown only to people who can see all leads.</p>
          )}
        </div>
      )}
    </Drawer>
  );
}

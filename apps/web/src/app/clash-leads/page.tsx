"use client";

import React, { useCallback, useState } from "react";
import { Eye, Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { attemptedByName, CLASH_CHANNELS, CLASH_MATCHES, leadCreatorName, LeadDetailDrawer } from "@/features/leads/LeadDetailDrawer";
import { LeadModal } from "@/features/leads/LeadModal";
import { leadsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import { canViewClashes } from "@/lib/nav-access";
import type { ClashLeadRecord, LeadRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const LIMIT = 20;
const FIELD = "h-9 rounded-lg border border-borderline bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none";

export default function ClashLeadsPage() {
  const toast = useToast();
  const allowed = canViewClashes(useAuth());
  const [leads, setLeads] = useState<ClashLeadRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ search: "", channel: "", matchedField: "", from: "", to: "" });
  const [activeLead, setActiveLead] = useState<LeadRecord | null>(null);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const res = await leadsApi.clashes({
        page,
        limit: LIMIT,
        search: filters.search.trim() || undefined,
        channel: filters.channel || undefined,
        matchedField: filters.matchedField || undefined,
        // Whole days in the user's own time zone.
        from: filters.from ? new Date(`${filters.from}T00:00:00`).toISOString() : undefined,
        to: filters.to ? new Date(`${filters.to}T23:59:59.999`).toISOString() : undefined,
      });
      if (!run.isCurrent()) return;
      const list = unwrapList<ClashLeadRecord>(res);
      setLeads(list.items);
      setTotal(Number(list.meta?.total ?? list.items.length));
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load clash leads", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [page, filters, toast]);

  const reload = useLiveData(load, allowed);

  const setFilter = (key: keyof typeof filters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const columns: Column<ClashLeadRecord>[] = [
    {
      key: "name",
      header: "Name",
      render: (r) => (
        <div>
          <span className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
            {r.name || "Unnamed"}
            {r.priority === "HIGH" && <Badge tone="rose">Hot</Badge>}
            <Badge tone="amber">Clash</Badge>
          </span>
          <p className="mt-0.5 break-all font-mono text-[11px] text-ink-muted">ID: {r.id}</p>
        </div>
      ),
    },
    {
      key: "contact",
      header: "Phone / Email",
      render: (r) => (
        <div>
          <p>{r.phone || "—"}</p>
          <p className="break-all text-xs text-ink-muted">{r.email || "—"}</p>
        </div>
      ),
    },
    // Related details share a column so the table fits without scrolling sideways.
    {
      key: "people",
      header: "Created By",
      render: (r) => (
        <div>
          <p>{leadCreatorName(r)}</p>
          <p className="text-xs text-ink-muted">Counsellor: {r.assignedTo?.name || "Unassigned"}</p>
        </div>
      ),
    },
    {
      key: "attempt",
      header: "Last Attempt By",
      render: (r) => (
        <div>
          <p>{r.latestAttempt ? attemptedByName(r.latestAttempt) : "—"}</p>
          <p className="text-xs text-ink-muted">{formatDateTime(r.latestAttempt?.createdAt)}</p>
        </div>
      ),
    },
    {
      key: "matched",
      header: "Matched / Source",
      render: (r) => (
        <div>
          <p>{r.latestAttempt ? CLASH_MATCHES[r.latestAttempt.matchedField] : "—"}</p>
          <p className="text-xs text-ink-muted">{r.latestAttempt ? CLASH_CHANNELS[r.latestAttempt.channel] : "—"}</p>
        </div>
      ),
    },
    { key: "count", header: "Attempts", render: (r) => <span className="font-semibold">{r.clashCount ?? 0}</span> },
    {
      key: "view",
      header: "",
      render: (r) => (
        <Button
          size="sm"
          variant="secondary"
          className="whitespace-nowrap"
          icon={<Eye className="h-3.5 w-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
            setActiveLead(r);
          }}
        >
          View Details
        </Button>
      ),
    },
  ];

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <AppShell>
      <PageHeader
        title="Clash Leads"
        subtitle="Leads that someone tried to add again. The existing lead is kept and every blocked attempt is counted."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-card border border-borderline bg-white p-3 shadow-card">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            aria-label="Search clash leads"
            placeholder="Search name, phone, email…"
            value={filters.search}
            onChange={(e) => setFilter("search", e.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/15"
          />
        </div>
        <select aria-label="Source" value={filters.channel} onChange={(e) => setFilter("channel", e.target.value)} className={FIELD}>
          <option value="">All sources</option>
          {Object.entries(CLASH_CHANNELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select aria-label="Matched field" value={filters.matchedField} onChange={(e) => setFilter("matchedField", e.target.value)} className={FIELD}>
          <option value="">Phone or email</option>
          <option value="PHONE">Matched phone</option>
          <option value="EMAIL">Matched email</option>
        </select>
        <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
          From
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter("from", e.target.value)} className={FIELD} />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
          To
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter("to", e.target.value)} className={FIELD} />
        </label>
      </div>

      <DataTable
        columns={columns}
        rows={leads}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No clash leads"
        emptyDescription="Leads appear here when someone tries to add them again."
        onRowClick={(row) => setActiveLead(row)}
      />

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <span className="text-xs text-ink-secondary">
            Page {page} of {totalPages}
          </span>
          <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}

      <LeadDetailDrawer
        lead={activeLead}
        initialTab="clashes"
        onClose={() => setActiveLead(null)}
        onEdit={(l) => setEditingLead(l)}
        onChanged={reload}
      />

      <LeadModal
        open={Boolean(editingLead)}
        onClose={() => setEditingLead(null)}
        onSaved={() => {
          void reload();
          // A new object makes the open drawer load the edited lead again.
          setActiveLead((lead) => lead && { ...lead });
        }}
        lead={editingLead}
      />
    </AppShell>
  );
}

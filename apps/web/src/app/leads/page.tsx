"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { KpiCard } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useLayout } from "@/features/layouts/useLayout";
import { Badge, OptionBadge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { useAuth } from "@/components/AuthProvider";
import { leadsApi } from "@/lib/api";
import { saveBlob, unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate } from "@/lib/cn";
import { LeadModal } from "@/features/leads/LeadModal";
import { LeadDetailDrawer } from "@/features/leads/LeadDetailDrawer";
import { LEAD_SOURCES, LEAD_VIEWS, dateRangeQuery, type LeadDashboard } from "@/features/leads/leadViews";
import { filterOptions as optionList, leadStatusRef, optionBody, optionChoices, optionFilter, optionName, useLeadOptions } from "@/features/leads/leadOptions";
import type { LeadRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const filterClass = "h-9 rounded-lg border border-borderline bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none";

function FilterSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<[string, string]>;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={filterClass}>
      {options.map(([id, text]) => (
        <option key={id} value={id}>{text}</option>
      ))}
    </select>
  );
}

function LeadsContent() {
  const toast = useToast();
  const params = useSearchParams();
  const { session, can } = useAuth();
  const isInternal = session?.workspaceType === "INTERNAL";
  const canUpdate = can("leads:update");
  const canAssign = can("leads:assign");

  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [listLayout, setListLayout] = useState<unknown>();
  const { arrange, query: layoutQuery, bar: previewBar } = useLayout("leads", listLayout);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(params.get("search") || "");
  const [filters, setFilters] = useState({
    status: params.get("status") || "",
    view: params.get("view") || "",
    source: params.get("source") || "",
    branchId: params.get("branchId") || "",
    assignedToId: params.get("assignedToId") || "",
    from: params.get("from") || "",
    to: params.get("to") || "",
  });
  const [filterOptions, setFilterOptions] = useState<Pick<LeadDashboard, "branches" | "byCounsellor">>({ branches: [], byCounsellor: [] });
  const canFilterTeam = can("reports:read");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = leads.length ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = leads.length ? rangeStart + leads.length - 1 : 0;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);
  const [activeLead, setActiveLead] = useState<LeadRecord | null>(null);

  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [counsellors, setCounsellors] = useState<Array<{ id: string; name: string }>>([]);
  const [assignToId, setAssignToId] = useState("");
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [newBulkStatus, setNewBulkStatus] = useState("CONTACTED");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  // The list loads again every few seconds, so its names stay up to date too.
  const lists = useLeadOptions(leads);
  // Lost needs a reason, so it cannot be set for many leads at once.
  const bulkStatuses = optionChoices(lists?.statuses.filter(({ code, worksLike }) => (worksLike ?? code) !== "LOST"), [
    { value: "NEW", label: "New" },
    { value: "CONTACTED", label: "Contacted" },
    { value: "QUALIFIED", label: "Qualified" },
    { value: "NOT_SURE", label: "Not Sure" },
    { value: "FOLLOW_UP", label: "Follow-up" },
    { value: "CONVERTED", label: "Converted" },
  ]);
  const bulkStatus = bulkStatuses.some(({ value }) => value === newBulkStatus) ? newBulkStatus : bulkStatuses[0]!.value;

  // Keeps the same text while the names load again, so the list is not loaded twice.
  const statusFilter = JSON.stringify({ ...optionFilter("status", filters.status, lists?.statuses), ...optionFilter("source", filters.source, lists?.sources) });
  const listQuery = useMemo(() => {
    const { from, to, status: _status, source: _source, ...rest } = filters;
    const query = { ...(JSON.parse(statusFilter) as Record<string, string>), ...rest, search: search.trim(), ...dateRangeQuery(from, to) };
    return Object.fromEntries(Object.entries(query).filter(([, value]) => value));
  }, [filters, search, statusFilter]);

  // Branch and counsellor names come with the dashboard numbers, already limited to visible leads.
  useEffect(() => {
    if (!canFilterTeam) return;
    leadsApi
      .dashboard()
      .then((res) => setFilterOptions(unwrapData<LeadDashboard>(res)))
      .catch(() => {});
  }, [canFilterTeam]);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const [listRes, statsRes] = await Promise.all([
        leadsApi.list({
          page,
          limit: pageSize,
          ...listQuery,
          ...layoutQuery,
        }),
        leadsApi.stats().catch(() => null),
      ]);
      if (!run.isCurrent()) return;
      const parsed = unwrapList<LeadRecord>(listRes);
      setLeads(parsed.items);
      setListLayout(parsed.meta?.layout);
      const count = Number(parsed.meta?.total ?? 0);
      setTotal(count);
      // Bulk changes can shrink the list, so never stay on an empty last page.
      const lastPage = Math.max(1, Math.ceil(count / pageSize));
      if (page > lastPage) setPage(lastPage);
      if (statsRes) {
        const s = unwrapData<Record<string, unknown>>(statsRes) || {};
        setStats((s.summary as Record<string, number>) || (s as Record<string, number>));
      }
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load leads", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [page, pageSize, listQuery, layoutQuery, toast]);

  // The checkboxes only cover the rows on screen, so a new page starts with none selected.
  const goToPage = (next: number) => {
    setSelectedIds([]);
    setPage(next);
  };

  const changeFilter = (patch: Partial<typeof filters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    goToPage(1);
  };

  const reload = useLiveData(load);

  const openBulkAssign = async () => {
    try {
      const res = await leadsApi.assignableCounsellors();
      setCounsellors(unwrapList<{ id: string; name: string }>(res).items);
    } catch (err) {
      setCounsellors([]);
      toast.error("Could not load counsellors", err instanceof Error ? err.message : "Error");
    }
    setBulkAssignOpen(true);
  };

  const submitBulkAssign = async () => {
    if (!assignToId) {
      toast.error("Select a counsellor");
      return;
    }
    setBulkBusy(true);
    try {
      const res = await leadsApi.bulkAssign({ leadIds: selectedIds, assignedToId: assignToId });
      const data = unwrapData<{ succeeded?: unknown[]; failed?: Array<{ message?: string }> }>(res);
      const failed = data?.failed || [];
      if (failed.length) {
        toast.error("Some leads could not be assigned", `${selectedIds.length - failed.length} assigned, ${failed.length} failed. ${failed[0]?.message || ""}`);
      } else {
        toast.success("Leads assigned", `${selectedIds.length} lead(s) updated.`);
      }
      setBulkAssignOpen(false);
      setSelectedIds([]);
      void reload();
    } catch (err) {
      toast.error("Bulk assign failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBulkBusy(false);
    }
  };

  const submitBulkStatus = async () => {
    setBulkBusy(true);
    try {
      await leadsApi.bulkStatus({
        leadIds: selectedIds,
        ...optionBody("status", bulkStatus, lists?.statuses),
        ...(lists?.statuses.some(({ code, worksLike }) => code === bulkStatus && !worksLike) ? { statusOption: null } : {}),
      });
      toast.success("Statuses updated", `${selectedIds.length} lead(s) updated.`);
      setBulkStatusOpen(false);
      setSelectedIds([]);
      void reload();
    } catch (err) {
      toast.error("Bulk status failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams(listQuery);
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      await saveBlob(`/api/crm/leads/export${suffix}`, "leads.csv");
      toast.success("Leads exported");
    } catch (err) {
      toast.error("Export failed", err instanceof Error ? err.message : "Error");
    } finally {
      setExporting(false);
    }
  };

  /** The table shows the code of a built-in source, until an admin gives that source another name. */
  const sourceName = ({ source, sourceOption }: LeadRecord) => {
    const original = LEAD_SOURCES.find(({ value }) => value === source)?.label;
    const current = optionName(lists?.sources, source, original);
    return sourceOption?.label ?? (current === original ? source : current);
  };

  const columns: Column<LeadRecord>[] = [
    {
      key: "name",
      header: "Lead",
      render: (r) => (
        <div>
          <p className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
            {r.name || r.fullName || "Unnamed"}
            {isInternal && r.priority === "HIGH" && <Badge tone="rose">Hot</Badge>}
            {isInternal && Boolean(r.clashCount) && <Badge tone="amber">Clash · {r.clashCount}</Badge>}
          </p>
          <p className="text-xs text-ink-muted">{r.email || "—"}</p>
        </div>
      ),
    },
    { key: "phone", header: "Phone", render: (r) => r.phone || "—" },
    { key: "source", header: "Source", render: (r) => sourceName(r) || "—" },
    { key: "state", header: "State", render: (r) => r.state || "—" },
    { key: "status", header: "Status", render: (r) => <OptionBadge status={leadStatusRef(r, lists?.statuses)} /> },
    {
      key: "assigned",
      header: "Counsellor",
      render: (r) => r.assignedTo?.name || <span className="text-ink-muted">Unassigned</span>,
    },
    { key: "created", header: "Created", render: (r) => formatDate(r.createdAt) },
  ];

  return (
    <AppShell>
      {previewBar}
      <PageHeader
        title="Leads & Follow-ups"
        subtitle="Track student inquiries, assign counsellors, import CSV lists, and convert leads."
        actions={
          <>
            {can("leads:import") && can("leads:create") && (
              <Link href="/leads/import">
                <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />}>
                  Import CSV
                </Button>
              </Link>
            )}
            {can("leads:export") && (
              <Button variant="secondary" loading={exporting} icon={<Download className="h-4 w-4" />} onClick={handleExport}>
                Export
              </Button>
            )}
            {can("leads:create") && (
              <Button
                icon={<Plus className="h-4 w-4" />}
                onClick={() => {
                  setEditingLead(null);
                  setModalOpen(true);
                }}
              >
                Add New Lead
              </Button>
            )}
          </>
        }
      />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Total Leads" value={stats.totalLeads ?? stats.total ?? leads.length} icon={<Users className="h-4 w-4" />} tone="indigo" />
        <KpiCard label="New Today" value={stats.newToday ?? stats.new ?? 0} icon={<Sparkles className="h-4 w-4" />} tone="sky" />
        <KpiCard label="Follow-ups Due" value={stats.followUpsDueToday ?? stats.followUpsDue ?? stats.overdueFollowUps ?? 0} icon={<CalendarClock className="h-4 w-4" />} tone="amber" />
        <KpiCard label="Converted" value={stats.converted ?? 0} icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" />
      </div>

      {/* Filter & Bulk Bar */}
      <div className="mb-4 flex flex-col gap-3 rounded-card border border-borderline bg-white p-3 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
            <input
              type="text"
              placeholder="Search name, phone, email…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                goToPage(1);
              }}
              className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/15"
            />
          </div>
          <FilterSelect
            label="List"
            value={filters.view}
            onChange={(view) => changeFilter({ view })}
            options={[["", "All Leads"], ...Object.entries(LEAD_VIEWS)]}
          />
          <FilterSelect
            label="Status"
            value={filters.status}
            onChange={(status) => changeFilter({ status })}
            options={[["", "All Statuses"], ...optionList(lists?.statuses, [
              ["NEW", "New"],
              ["CONTACTED", "Contacted"],
              ["QUALIFIED", "Qualified"],
              ["NOT_SURE", "Not Sure"],
              ["FOLLOW_UP", "Follow-up"],
              ["CONVERTED", "Converted"],
              ["LOST", "Lost"],
              ["INVALID", "Invalid"],
            ])]}
          />
          <FilterSelect
            label="Source"
            value={filters.source}
            onChange={(source) => changeFilter({ source })}
            options={[["", "All Sources"], ...optionList(lists?.sources, LEAD_SOURCES.map((s): [string, string] => [s.value, s.label]))]}
          />
          {canFilterTeam && (
            <>
              <FilterSelect
                label="Branch"
                value={filters.branchId}
                onChange={(branchId) => changeFilter({ branchId })}
                options={[["", "All Branches"], ...filterOptions.branches.map((b): [string, string] => [b.id, b.name])]}
              />
              <FilterSelect
                label="Counsellor"
                value={filters.assignedToId}
                onChange={(assignedToId) => changeFilter({ assignedToId })}
                options={[["", "All Counsellors"], ...filterOptions.byCounsellor.flatMap((c): Array<[string, string]> => (c.id ? [[c.id, c.name ?? "Unknown"]] : []))]}
              />
            </>
          )}
          <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
            From
            <input type="date" max={filters.to || undefined} value={filters.from} onChange={(e) => changeFilter({ from: e.target.value })} className={filterClass} />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
            To
            <input type="date" min={filters.from || undefined} value={filters.to} onChange={(e) => changeFilter({ to: e.target.value })} className={filterClass} />
          </label>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg bg-brand-soft px-3 py-1.5">
            <span className="text-xs font-semibold text-brand">{selectedIds.length} selected</span>
            {canAssign && (
              <Button size="sm" variant="secondary" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={openBulkAssign}>
                Bulk Assign
              </Button>
            )}
            {canUpdate && (
              <Button size="sm" variant="secondary" onClick={() => setBulkStatusOpen(true)}>
                Bulk Status
              </Button>
            )}
          </div>
        )}
      </div>

      <DataTable
        columns={arrange(columns)}
        rows={leads}
        rowKey={(r) => r.id}
        loading={loading}
        selectable={canAssign || canUpdate}
        selectedIds={selectedIds}
        onToggleRow={(id) =>
          setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
        }
        onToggleAll={(checked) => setSelectedIds(checked ? leads.map((l) => l.id) : [])}
        onRowClick={(row) => setActiveLead(row)}
      />

      {total > 0 && (
        <nav aria-label="Lead pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-secondary">
            <span>Showing {rangeStart}–{rangeEnd} of {total} leads</span>
            <label className="flex items-center gap-2">
              Rows per page
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  goToPage(1);
                }}
                className="h-8 rounded-lg border border-borderline bg-white px-2 text-xs text-ink focus:border-brand focus:outline-none"
              >
                {[10, 20, 50, 100].map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" disabled={loading || page <= 1} onClick={() => goToPage(page - 1)}>
              Previous
            </Button>
            <span aria-live="polite" className="text-xs text-ink-secondary">
              Page {page} of {totalPages}
            </span>
            <Button variant="secondary" size="sm" disabled={loading || page >= totalPages} onClick={() => goToPage(page + 1)}>
              Next
            </Button>
          </div>
        </nav>
      )}

      <LeadModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={() => {
          void reload();
          // A new object makes an open drawer load the edited lead again.
          setActiveLead((lead) => lead && { ...lead });
        }}
        lead={editingLead}
      />

      <LeadDetailDrawer
        lead={activeLead}
        onClose={() => setActiveLead(null)}
        onEdit={(l) => {
          setEditingLead(l);
          setModalOpen(true);
        }}
        onChanged={reload}
      />

      <Modal
        open={bulkAssignOpen}
        onClose={() => setBulkAssignOpen(false)}
        title="Bulk Assign Leads"
        subtitle={`Assign ${selectedIds.length} selected lead(s) to a counsellor.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={bulkBusy} onClick={() => setBulkAssignOpen(false)}>Cancel</Button>
            <Button loading={bulkBusy} onClick={submitBulkAssign}>Assign Leads</Button>
          </>
        }
      >
        <Select
          label="Counsellor"
          placeholder="Select counsellor"
          value={assignToId}
          onChange={(e) => setAssignToId(e.target.value)}
          options={counsellors.map((c) => ({ value: c.id, label: c.name }))}
        />
      </Modal>

      <Modal
        open={bulkStatusOpen}
        onClose={() => setBulkStatusOpen(false)}
        title="Bulk Update Status"
        subtitle={`Update status for ${selectedIds.length} selected lead(s).`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={bulkBusy} onClick={() => setBulkStatusOpen(false)}>Cancel</Button>
            <Button loading={bulkBusy} onClick={submitBulkStatus}>Update Status</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select
            label="New Status"
            value={bulkStatus}
            onChange={(e) => setNewBulkStatus(e.target.value)}
            options={bulkStatuses}
          />
        </div>
      </Modal>
    </AppShell>
  );
}

/** A new link, such as a dashboard card, starts the page again with its own filters. */
function LeadsForUrl() {
  return <LeadsContent key={useSearchParams().toString()} />;
}

export default function LeadsPage() {
  return (
    <Suspense>
      <LeadsForUrl />
    </Suspense>
  );
}

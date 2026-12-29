"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Copy, Download, FileSpreadsheet, Filter, Printer, RotateCcw, Search, Sparkles, Users, XCircle } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Card, KpiCard } from "@/components/ui/Card";
import type { TableSort } from "@/components/ui/DataTable";
import { DateInput } from "@/components/ui/DateInput";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { LeadDetailDrawer } from "@/features/leads/LeadDetailDrawer";
import { LeadModal } from "@/features/leads/LeadModal";
import { LeadReportTable } from "@/features/leads/LeadReportTable";
import { ReminderModal } from "@/features/leads/ReminderModal";
import { EMPTY_REPORT_FILTERS, filterQuery, printTable, REPORT_STATUS, reportTable, toClipboardText, type ReportFilters } from "@/features/leads/lead-report";
import { leadsApi } from "@/lib/api";
import { saveBlob, unwrapData } from "@/lib/api-client";
import { canOpenPath } from "@/lib/nav-access";
import type { LeadRecord, LeadReportData, LeadReportOptions, LeadReportRow } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const SEARCH_DELAY_MS = 350;
const NEWEST_FIRST: TableSort = { key: "createdAt", order: "desc" };
const NO_LEADS: LeadReportData = { items: [], total: 0, summary: { total: 0, followUp: 0, untouched: 0, registered: 0, cancelled: 0 } };
const NO_OPTIONS: LeadReportOptions = { sources: [], branches: [], counsellors: [], states: [] };
const STATUS_OPTIONS = Object.entries(REPORT_STATUS).map(([value, { label }]) => ({ value, label }));

const errorText = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");
const toOptions = (items: Array<{ id: string; name: string }>) => items.map(({ id, name }) => ({ value: id, label: name }));

type Busy = "copy" | "page" | "xlsx" | "csv" | null;

export default function LeadReportPage() {
  const toast = useToast();
  const auth = useAuth();
  const allowed = Boolean(auth.session) && canOpenPath(auth, "/leads/report");
  const canExport = auth.can("leads:export");

  const [data, setData] = useState<LeadReportData>(NO_LEADS);
  const [options, setOptions] = useState<LeadReportOptions>(NO_OPTIONS);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const [applied, setApplied] = useState<ReportFilters>(EMPTY_REPORT_FILTERS);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<TableSort>(NEWEST_FIRST);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [busy, setBusy] = useState<Busy>(null);
  const [activeLead, setActiveLead] = useState<LeadRecord | null>(null);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);
  const [remindLead, setRemindLead] = useState<LeadReportRow | null>(null);

  // The list waits until typing pauses, so a search does not send one request per letter.
  useEffect(() => {
    const wanted = searchText.trim();
    if (wanted === search) return;
    const timer = setTimeout(() => {
      setSearch(wanted);
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search, searchText]);

  const conditions = useMemo(
    () => ({ ...filterQuery(applied), search: search || undefined, sortBy: sort.key, sortOrder: sort.order }),
    [applied, search, sort],
  );

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const report = unwrapData<LeadReportData>(await leadsApi.report({ ...conditions, page, limit: pageSize }));
      if (!run.isCurrent()) return;
      setData(report);
      // The last lead of the last page may have moved to another status.
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(report.total / pageSize))));
    } catch (error) {
      if (run.kind === "background" || !run.isCurrent()) return;
      setData(NO_LEADS);
      toast.error("Could not load the lead report", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [conditions, page, pageSize, toast]);
  const reload = useLiveData(load, allowed);

  useEffect(() => {
    if (!allowed) return;
    let open = true;
    leadsApi.reportOptions()
      .then((response) => { if (open) setOptions(unwrapData<LeadReportOptions>(response)); })
      .catch((error) => { if (open) toast.error("Could not load the filter choices", errorText(error)); });
    return () => { open = false; };
  }, [allowed, toast]);

  const wrongDates = Boolean(draft.from && draft.to && draft.from > draft.to);
  const setFilter = <K extends keyof ReportFilters>(key: K, value: ReportFilters[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    if (wrongDates) return;
    setApplied(draft);
    setPage(1);
  };
  const reset = () => {
    setDraft(EMPTY_REPORT_FILTERS);
    setApplied(EMPTY_REPORT_FILTERS);
    setSearchText("");
    setSearch("");
    setSort(NEWEST_FIRST);
    setPage(1);
  };
  const toggleSort = (key: string) => {
    setSort((current) => ({ key, order: current.key === key && current.order === "asc" ? "desc" : "asc" }));
    setPage(1);
  };

  const firstNumber = (page - 1) * pageSize + 1;
  const run = async (kind: Exclude<Busy, null>, failure: string, action: () => Promise<void>) => {
    setBusy(kind);
    try {
      await action();
    } catch (error) {
      toast.error(failure, errorText(error));
    } finally {
      setBusy(null);
    }
  };
  const copy = () => run("copy", "Could not copy", async () => {
    await navigator.clipboard.writeText(toClipboardText(reportTable(data.items, firstNumber)));
    toast.success("Copied", `${data.items.length} leads on this page. Paste them into Excel or a message.`);
  });
  const print = () => {
    try {
      printTable("Lead Report", reportTable(data.items, firstNumber));
    } catch (error) {
      toast.error("Could not print", errorText(error));
    }
  };
  const download = (kind: "page" | "xlsx" | "csv") => run(kind, "Could not export", () => {
    const format = kind === "xlsx" ? "xlsx" : "csv";
    const query = kind === "page" ? { ...conditions, page, limit: pageSize } : conditions;
    return saveBlob(leadsApi.reportExportPath(format, query), kind === "page" ? `lead-report-page-${page}.csv` : `lead-report.${format}`);
  });

  const empty = loading || !data.items.length;
  const { summary } = data;

  return (
    <AppShell>
      <PageHeader title="Lead Report" subtitle="Filter, search and export leads. The cards follow the filters and the search." />

      <Card className="mb-4 p-4">
        <form onSubmit={apply} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MultiSelect label="Source" options={toOptions(options.sources)} values={draft.sources} onChange={(values) => setFilter("sources", values)} />
          <MultiSelect label="Branch" options={toOptions(options.branches)} values={draft.branchIds} onChange={(values) => setFilter("branchIds", values)} />
          <MultiSelect
            label="Counsellor"
            options={[{ value: "NONE", label: "Not assigned" }, ...toOptions(options.counsellors)]}
            values={draft.counsellorIds}
            onChange={(values) => setFilter("counsellorIds", values)}
          />
          <MultiSelect label="State" options={toOptions(options.states)} values={draft.stateIds} onChange={(values) => setFilter("stateIds", values)} />
          <MultiSelect label="Status" options={STATUS_OPTIONS} values={draft.statuses} onChange={(values) => setFilter("statuses", values)} />
          <DateInput label="Upload Date From" value={draft.from} onChange={(value) => setFilter("from", value)} />
          <DateInput label="Upload Date To" value={draft.to} onChange={(value) => setFilter("to", value)} error={wrongDates ? "Choose a date on or after the From date." : undefined} />
          <div className="flex items-start gap-2 sm:pt-[22px]">
            <Button type="submit" disabled={wrongDates} icon={<Filter className="h-4 w-4" />}>Apply</Button>
            <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" />} onClick={reset}>Reset</Button>
          </div>
        </form>
      </Card>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label="Total Leads" value={summary.total.toLocaleString("en-IN")} icon={<Users className="h-4 w-4" />} />
        <KpiCard label="In Follow-up" value={summary.followUp.toLocaleString("en-IN")} tone="sky" icon={<CalendarClock className="h-4 w-4" />} />
        <KpiCard label="Un-Touched" value={summary.untouched.toLocaleString("en-IN")} tone="amber" icon={<Sparkles className="h-4 w-4" />} />
        <KpiCard label="Registration Done" value={summary.registered.toLocaleString("en-IN")} tone="emerald" icon={<CheckCircle2 className="h-4 w-4" />} />
        <KpiCard label="Cancel" value={summary.cancelled.toLocaleString("en-IN")} tone="rose" icon={<XCircle className="h-4 w-4" />} />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {canExport && (
            <>
              <Button size="sm" variant="secondary" disabled={empty || Boolean(busy)} loading={busy === "copy"} icon={<Copy className="h-3.5 w-3.5" />} onClick={copy}>Copy</Button>
              <Button size="sm" variant="secondary" disabled={empty || Boolean(busy)} loading={busy === "page"} icon={<Download className="h-3.5 w-3.5" />} onClick={() => download("page")}>CSV (Page)</Button>
              <Button size="sm" variant="secondary" disabled={empty || Boolean(busy)} icon={<Printer className="h-3.5 w-3.5" />} onClick={print}>Print</Button>
              <Button size="sm" variant="secondary" disabled={empty || Boolean(busy)} loading={busy === "xlsx"} icon={<FileSpreadsheet className="h-3.5 w-3.5" />} onClick={() => download("xlsx")}>Export All (Excel)</Button>
              <Button size="sm" variant="secondary" disabled={empty || Boolean(busy)} loading={busy === "csv"} icon={<Download className="h-3.5 w-3.5" />} onClick={() => download("csv")}>Export All (CSV)</Button>
            </>
          )}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            aria-label="Search the lead report"
            placeholder="Search name, father, mobile, lead ID…"
            maxLength={200}
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-white pl-9 pr-3 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
          />
        </div>
      </div>

      <LeadReportTable
        rows={data.items}
        loading={loading}
        firstNumber={firstNumber}
        sort={sort}
        onSort={toggleSort}
        onView={(row) => setActiveLead({ id: row.id, name: row.name, phone: row.phone ?? undefined, status: row.leadStatus })}
        onRemind={auth.can("leads:update") ? setRemindLead : undefined}
      />
      <Pagination
        page={page}
        pageSize={pageSize}
        total={data.total}
        onPage={setPage}
        onPageSize={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />

      {remindLead && <ReminderModal lead={remindLead} onClose={() => setRemindLead(null)} />}
      <LeadDetailDrawer lead={activeLead} onClose={() => setActiveLead(null)} onEdit={setEditingLead} onChanged={reload} />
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

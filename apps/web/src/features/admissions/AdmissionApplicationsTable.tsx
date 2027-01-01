"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { OptionBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { filterChoices, optionOf } from "@/features/dropdowns/options";
import { admissionsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import type { AdmissionStudentGroup, CollegeRecord, FormOption } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { rememberApplicationList } from "./application-list-return";
import { collegeIdForSlug, collegeSlugs } from "./college-slugs";
import { OfficerNames } from "./OfficerNames";

export function AdmissionApplicationsTable({ pageSize = 20 }: { pageSize?: number }) {
  return <Suspense fallback={null}><ApplicationsTable pageSize={pageSize} /></Suspense>;
}

/** Filters and page live in the URL so Back returns to the same list. */
function ApplicationsTable({ pageSize }: { pageSize: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const urlSearch = params.get("q") || "";
  const status = params.get("status") || "";
  const collegeSlug = params.get("college") || "";
  const oldCollegeId = params.get("collegeId") || "";
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const [rows, setRows] = useState<AdmissionStudentGroup[]>([]);
  const [statuses, setStatuses] = useState<FormOption[]>([]);
  const [colleges, setColleges] = useState<CollegeRecord[] | null>(null);
  const slugs = useMemo(() => collegeSlugs(colleges || []), [colleges]);
  const collegeId = oldCollegeId || collegeIdForSlug(slugs, collegeSlug) || "";
  // The address holds a college name, which the list request needs as a college. Wait until it can be looked up.
  const waiting = Boolean(collegeSlug) && !colleges;
  const [search, setSearch] = useState(urlSearch);
  const sentSearch = useRef(urlSearch);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    admissionsApi.colleges().then((res) => setColleges(unwrapList<CollegeRecord>(res).items)).catch(() => setColleges([]));
  }, []);

  // Holds changes the URL has not caught up with, so quick successive filters are not lost.
  const query = params.toString();
  const pendingQuery = useRef(query);
  useEffect(() => { pendingQuery.current = query; }, [query]);

  const listUrl = useCallback((changes: Record<string, string>) => {
    const next = new URLSearchParams(pendingQuery.current);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const value = next.toString();
    return value ? `${pathname}?${value}` : pathname;
  }, [pathname]);

  const updateList = useCallback((changes: Record<string, string>) => {
    const url = listUrl(changes);
    pendingQuery.current = url.split("?")[1] || "";
    router.replace(url, { scroll: false });
  }, [listUrl, router]);

  // Follow outside URL changes (such as the sidebar link) without overwriting what is being typed.
  useEffect(() => {
    if (urlSearch === sentSearch.current) return;
    sentSearch.current = urlSearch;
    setSearch(urlSearch);
  }, [urlSearch]);

  useEffect(() => {
    const value = search.trim();
    if (value === sentSearch.current) return;
    const timer = setTimeout(() => {
      sentSearch.current = value;
      updateList({ q: value, page: "" });
    }, 300);
    return () => clearTimeout(timer);
  }, [search, updateList]);

  // Older links and bookmarks named the college by its ID.
  useEffect(() => {
    if (oldCollegeId && colleges) updateList({ collegeId: "", college: slugs.get(oldCollegeId) || "" });
  }, [colleges, oldCollegeId, slugs, updateList]);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const res = await admissionsApi.portalApplications({
        search: urlSearch || undefined,
        status: status || undefined,
        collegeId: collegeId || undefined,
        page,
        pageSize,
      });
      if (!run.isCurrent()) return;
      const result = unwrapList<AdmissionStudentGroup>(res);
      setRows(result.items);
      setStatuses((result.meta?.statuses as FormOption[] | undefined) ?? []);
      setTotal(Number(result.meta?.total ?? result.items.length));
    } catch (err) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load applications", err instanceof Error ? err.message : "Please try again.");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [collegeId, page, pageSize, status, toast, urlSearch]);

  useLiveData(load, !waiting);

  const openApplication = (slug: string) => {
    rememberApplicationList(listUrl({ q: search.trim() }));
    router.push(`/admission-portal/applications/${encodeURIComponent(slug)}`);
  };

  const columns: Column<AdmissionStudentGroup>[] = [
    {
      key: "student",
      header: "Student",
      render: (row) => <div className="min-w-[160px]"><p className="font-medium text-ink">{row.student.fullName || row.student.id}</p><p className="text-xs text-ink-muted">{row.student.registrationId || row.student.phone || ""}</p></div>,
    },
    {
      key: "colleges",
      header: "College Applications",
      className: "w-full",
      render: (row) => <div className="space-y-2">{row.applications.map((application) => (
        <div key={application.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-borderline bg-slate-50/70 px-3 py-2">
          {typeof application.preference === "number" && <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">Preference {application.preference}</span>}
          <span className="min-w-[140px] flex-1 text-sm font-medium text-ink">{application.college?.name || "College"}</span>
          <span className="text-xs text-ink-secondary"><span className="text-ink-muted">Officer: </span><OfficerNames application={application} /></span>
          <OptionBadge status={application.status || optionOf(statuses, "CREATED")} />
          <Button size="sm" variant="secondary" aria-label={`View ${application.college?.name || "college"} application`} onClick={() => openApplication(application.slug || application.id)}>View</Button>
        </div>
      ))}</div>,
    },
  ];

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const goToPage = (value: number) => updateList({ page: value > 1 ? String(value) : "" });

  // The list can shrink while an application is open; fall back to its last page.
  useEffect(() => {
    if (!loading && total > 0 && page > totalPages) updateList({ page: totalPages > 1 ? String(totalPages) : "" });
  }, [loading, page, total, totalPages, updateList]);

  return <div>
    <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-card border border-borderline bg-white p-3 shadow-card">
      <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" /><input type="text" placeholder="Search student or college…" value={search} onChange={(event) => setSearch(event.target.value)} className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none" /></div>
      <select aria-label="Filter by status" value={status} onChange={(event) => updateList({ status: event.target.value, page: "" })} className="h-9 rounded-lg border border-borderline bg-white px-3 text-sm"><option value="">All Statuses</option>{filterChoices(statuses).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select>
      <select aria-label="Filter by college" value={collegeId} onChange={(event) => updateList({ college: slugs.get(event.target.value) || "", page: "" })} className="h-9 rounded-lg border border-borderline bg-white px-3 text-sm"><option value="">All Colleges</option>{(colleges || []).map((college) => <option key={college.id} value={college.id}>{college.name}</option>)}</select>
    </div>
    <DataTable columns={columns} rows={rows} rowKey={(row) => row.student.id} loading={loading} />
    <div className="mt-3 flex items-center justify-between text-xs text-ink-secondary"><span>{total} students</span><div className="flex items-center gap-2"><Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</Button><span>Page {page} of {totalPages}</span><Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>Next</Button></div></div>
  </div>;
}

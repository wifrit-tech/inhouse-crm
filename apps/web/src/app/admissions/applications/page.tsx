"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { OptionBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { admissionsApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate } from "@/lib/cn";
import { ApplicationDrawer } from "@/features/admissions/ApplicationDrawer";
import { collegeIdForSlug, collegeSlugs } from "@/features/admissions/college-slugs";
import { OfficerNames } from "@/features/admissions/OfficerNames";
import { filterChoices, optionOf } from "@/features/dropdowns/options";
import { useLayout } from "@/features/layouts/useLayout";
import type { AdmissionApplication, CollegeRecord, FormOption } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const LIST_PATH = "/admissions/applications";

/** Changes the address without reloading the list, so its filters and scroll position stay. */
const showAddress = (slug?: string) =>
  window.history.pushState(null, "", `${LIST_PATH}${slug ? `/${encodeURIComponent(slug)}` : ""}${window.location.search}`);

function ApplicationsContent() {
  const toast = useToast();
  const params = useSearchParams();
  const [rows, setRows] = useState<AdmissionApplication[]>([]);
  const [names, setNames] = useState<{ statuses?: FormOption[]; examStatuses?: FormOption[] }>({});
  const [listLayout, setListLayout] = useState<unknown>();
  const { arrange, query: layoutQuery, bar: previewBar } = useLayout("applications", listLayout);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  // The address names the open application, so it can be shared, reloaded and closed with the Back button.
  const pathname = usePathname();
  const slug = pathname.startsWith(`${LIST_PATH}/`) ? decodeURIComponent(pathname.slice(LIST_PATH.length + 1)) : "";
  const [selected, setSelected] = useState<{ slug: string; id: string } | null>(null);
  const selectedId = selected && selected.slug === slug ? selected.id : null;

  const collegeSlug = params.get("college") || "";
  const oldCollegeId = params.get("collegeId") || "";
  const [colleges, setColleges] = useState<CollegeRecord[] | null>(null);
  const slugs = useMemo(() => collegeSlugs(colleges || []), [colleges]);
  const collegeId = oldCollegeId || collegeIdForSlug(slugs, collegeSlug) || "";
  const needsColleges = Boolean(collegeSlug || oldCollegeId);

  useEffect(() => {
    if (needsColleges)
      admissionsApi.colleges().then((res) => setColleges(unwrapList<CollegeRecord>(res).items)).catch(() => setColleges([]));
  }, [needsColleges]);

  // Older links and bookmarks named the college by its ID.
  useEffect(() => {
    if (!oldCollegeId || !colleges) return;
    const readable = slugs.get(oldCollegeId);
    window.history.replaceState(null, "", `${window.location.pathname}${readable ? `?college=${readable}` : ""}`);
  }, [colleges, oldCollegeId, slugs]);

  useEffect(() => {
    if (!slug || selected?.slug === slug) return;
    let current = true;
    admissionsApi.applicationBySlug(slug)
      .then((res) => { if (current) setSelected({ slug, id: unwrapData<{ id: string }>(res).id }); })
      .catch((err) => {
        if (!current) return;
        toast.error("Could not open the application", err instanceof Error ? err.message : "Please try again.");
        window.history.replaceState(null, "", `${LIST_PATH}${window.location.search}`);
      });
    return () => { current = false; };
  }, [selected, slug, toast]);

  const openApplication = (row: AdmissionApplication) => {
    setSelected({ slug: row.slug || "", id: row.id });
    if (row.slug) showAddress(row.slug);
  };
  const closeApplication = useCallback(() => {
    setSelected(null);
    if (window.location.pathname !== LIST_PATH) showAddress();
  }, []);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const res = await admissionsApi.applications({
        collegeId: collegeId || undefined,
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        page: 1,
        pageSize: 30,
        ...layoutQuery,
      });
      if (!run.isCurrent()) return;
      const list = unwrapList<AdmissionApplication>(res);
      setRows(list.items);
      setNames(list.meta ?? {});
      setListLayout(list.meta?.layout);
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load applications", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [collegeId, layoutQuery, search, statusFilter, toast]);

  const reload = useLiveData(load, !collegeSlug || Boolean(colleges));

  const columns: Column<AdmissionApplication>[] = [
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <span className="font-medium text-ink">
          {r.student?.fullName ||
            r.student?.name ||
            [r.student?.firstName, r.student?.lastName].filter(Boolean).join(" ") ||
            r.id}
        </span>
      ),
    },
    { key: "college", header: "College", render: (r) => r.college?.name || "—" },
    { key: "status", header: "Status", render: (r) => <OptionBadge status={r.status || optionOf(names.statuses, "CREATED")} /> },
    { key: "exam", header: "Exam", render: (r) => <OptionBadge status={r.examStatus || optionOf(names.examStatuses, "PENDING")} /> },
    { key: "assignee", header: "Officer", render: (r) => <OfficerNames application={r} /> },
    { key: "created", header: "Updated", render: (r) => formatDate(r.updatedAt || r.createdAt) },
    {
      key: "actions",
      header: "Actions",
      className: "whitespace-nowrap",
      render: (r) => (
        <Button size="sm" variant="secondary" aria-label={`View details: ${r.student?.fullName || "application"}, ${r.college?.name || "college"}`} onClick={() => openApplication(r)}>
          View Details
        </Button>
      ),
    },
  ];

  return (
    <AppShell>
      {previewBar}
      <PageHeader
        title="Admission Applications"
        subtitle="Choose View Details to open an application."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-card border border-borderline bg-white p-3 shadow-card">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            placeholder="Search student or college…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-borderline bg-white px-3 text-sm"
        >
          <option value="">All Statuses</option>
          {filterChoices(names.statuses).map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      <DataTable
        columns={arrange(columns)}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
      />

      <ApplicationDrawer
        applicationId={selectedId}
        onClose={closeApplication}
        onChanged={reload}
      />
    </AppShell>
  );
}

export default function AdmissionsApplicationsPage() {
  return (
    <Suspense>
      <ApplicationsContent />
    </Suspense>
  );
}

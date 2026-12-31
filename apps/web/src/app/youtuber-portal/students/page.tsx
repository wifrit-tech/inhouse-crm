"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, Search, X } from "lucide-react";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { youTubersApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { LoadState, leadColumns } from "../dashboard-data";
import { StudentModal, formatPhone } from "../student-modal";
import type { YouTuberDashboard } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

type Row = YouTuberDashboard["leads"][number];

/** How long typing must pause before the search is sent. */
const SEARCH_DELAY_MS = 400;

export default function YouTuberStudentsPage() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState({ page: 1, limit: 10, search: "" });
  const [data, setData] = useState<{ rows: Row[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Every key press restarts the wait. A new search starts again from page 1.
  useEffect(() => {
    const search = text.trim();
    const timer = setTimeout(
      () => setQuery((current) => (current.search === search ? current : { ...current, page: 1, search })),
      search ? SEARCH_DELAY_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [text]);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const { items, meta } = unwrapList<Row>(await youTubersApi.students({ ...query, search: query.search || undefined }));
      // A slower answer to an older search must not replace the newer one.
      if (!run.isCurrent()) return;
      const total = Number(meta?.total ?? items.length);
      setData({ rows: items, total });
      setError("");
      const lastPage = Math.max(1, Math.ceil(total / query.limit));
      if (query.page > lastPage) setQuery((current) => ({ ...current, page: lastPage }));
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      setError(err instanceof Error ? err.message : "Could not load your students. Please try again.");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [query]);
  const reload = useLiveData(load);
  const [open, setOpen] = useState<Row | null>(null);
  const columns = useMemo<Column<Row>[]>(() => {
    const [name, ...rest] = leadColumns;
    return [
      name!,
      { key: "phone", header: "Phone Number", render: (r) => <span className="whitespace-nowrap tabular-nums">{formatPhone(r.phone) || "—"}</span> },
      ...rest,
      {
        key: "action",
        header: "Action",
        render: (r) => (
          <button
            type="button"
            title="View details"
            aria-label={`View ${r.name || "student"}`}
            onClick={() => setOpen(r)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-soft text-brand transition hover:bg-brand hover:text-white hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          >
            <Eye className="h-4 w-4" />
          </button>
        ),
      },
    ];
  }, []);
  if (!data) return <LoadState error={error} onRetry={reload} />;

  const { rows, total } = data;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-ink">My Students</h1>
        <p className="mt-1 text-sm text-ink-secondary">{total} {total === 1 ? "student" : "students"} {query.search ? `found for "${query.search}".` : "credited to you."}</p>
      </div>
      <div className="relative w-full sm:max-w-sm">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="text"
          aria-label="Search students"
          placeholder="Search name, phone or email…"
          maxLength={200}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="h-11 w-full rounded-xl border border-borderline bg-white pl-10 pr-10 text-sm text-ink shadow-sm transition placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
        />
        {text && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setText("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-muted transition hover:bg-subtle hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle={query.search ? "No students found" : "No students yet"}
        emptyDescription={query.search ? "Try another name, phone number or email." : "Students credited to you will appear here."}
      />
      <Pagination
        page={query.page}
        pageSize={query.limit}
        total={total}
        onPage={(page) => setQuery((current) => ({ ...current, page }))}
        onPageSize={(limit) => setQuery((current) => ({ ...current, page: 1, limit }))}
      />
      {open && <StudentModal key={open.id} row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

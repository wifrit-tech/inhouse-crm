"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Pagination } from "@/components/ui/Pagination";
import type { BatchQuery } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import { errorText } from "./types";

interface HistoryEntry { id: string; createdAt: string; actor: string | null }

/** Who did what and when, newest first. Wrap `fetchPage` in useCallback. */
export function HistoryList<T extends HistoryEntry>({ fetchPage, describe }: {
  fetchPage: (query: BatchQuery) => Promise<unknown>;
  describe: (entry: T) => React.ReactNode;
}) {
  const [entries, setEntries] = useState<T[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const load = useCallback(async (isCurrent: () => boolean) => {
    try {
      const list = unwrapList<T>(await fetchPage({ page, pageSize }));
      if (!isCurrent()) return;
      setEntries(list.items);
      setTotal(Number(list.meta?.total ?? list.items.length));
      setError("");
    } catch (failure) {
      if (isCurrent()) setError(errorText(failure));
    }
  }, [fetchPage, page, pageSize]);
  useEffect(() => {
    let current = true;
    void load(() => current);
    return () => { current = false; };
  }, [load]);

  if (error) return <p className="py-8 text-center text-sm text-rose-600">{error}</p>;
  if (!entries) return <p className="flex items-center justify-center gap-2 py-8 text-sm text-ink-secondary"><Loader2 className="h-4 w-4 animate-spin text-brand" /> Loading history…</p>;
  if (!entries.length) return <p className="py-8 text-center text-sm text-ink-muted">No history yet.</p>;
  return (
    <>
      <ol className="divide-y divide-borderline">
        {entries.map((entry) => (
          <li key={entry.id} className="py-3 text-sm">
            <div className="text-ink">{describe(entry)}</div>
            <p className="mt-1 text-xs text-ink-muted">{entry.actor ?? "System"} · {formatDateTime(entry.createdAt)}</p>
          </li>
        ))}
      </ol>
      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={setPage}
        onPageSize={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />
    </>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TableSort } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi, type BatchQuery } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { EMPTY_FILTERS, EMPTY_REFERENCE, errorText, filterQuery, type BatchReference, type FilterValues } from "./types";

const SEARCH_DELAY_MS = 350;

/** Names for the filters and forms. */
export function useBatchReference(enabled = true) {
  const toast = useToast();
  const [reference, setReference] = useState<BatchReference>(EMPTY_REFERENCE);
  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<BatchReference>(await batchesApi.referenceData());
      if (run.isCurrent()) setReference(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the batch options", errorText(error));
    }
  }, [toast]);
  const reload = useLiveData(load, enabled);
  return { reference, reload };
}

/** What a list starts with, when it reopens as the user left it. */
export interface ListStart<F> {
  filters: F;
  sort: TableSort | null;
  page: number;
  pageSize: number;
}
export type BatchListStart = ListStart<FilterValues>;

export const useBatchList = <T,>(fetchPage: (query: BatchQuery) => Promise<unknown>, enabled = true, start?: BatchListStart) =>
  useServerList<T, FilterValues>(fetchPage, EMPTY_FILTERS, filterQuery, enabled, start);

/** Filters, sorting and pages of one server-side list. `fetchPage` and `toQuery` must not change on every render. `start` is read only once. */
export function useServerList<T, F extends { search: string }>(
  fetchPage: (query: BatchQuery) => Promise<unknown>,
  initialFilters: F,
  toQuery: (values: F) => BatchQuery,
  enabled = true,
  start?: ListStart<F>,
) {
  const toast = useToast();
  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filters, setFilterValues] = useState<F>(start?.filters ?? initialFilters);
  const [search, setSearch] = useState((start?.filters ?? initialFilters).search);
  const [sort, setSort] = useState<TableSort | null>(start?.sort ?? null);
  const [page, setPage] = useState(start?.page ?? 1);
  const [pageSize, setPageSizeValue] = useState(start?.pageSize ?? 20);

  // The list waits until typing pauses, so a search does not send one request per letter.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(filters.search), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filters.search]);

  const conditions = useMemo(() => ({
    ...toQuery({ ...filters, search }),
    ...(sort ? { sort: sort.key, order: sort.order } : {}),
    // Typing changes filters.search at once, but only the delayed search may reload the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [JSON.stringify({ ...filters, search: "" }), search, sort, toQuery]);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const list = unwrapList<T>(await fetchPage({ ...conditions, page, pageSize }));
      if (!run.isCurrent()) return;
      const count = Number(list.meta?.total ?? list.items.length);
      setRows(list.items);
      setTotal(count);
      // The last row of the last page may have been removed.
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(count / pageSize))));
    } catch (error) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load the list", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [conditions, fetchPage, page, pageSize, toast]);
  const reload = useLiveData(load, enabled);

  const setFilters = useCallback((values: F) => {
    setFilterValues(values);
    setPage(1);
  }, []);
  const setPageSize = useCallback((size: number) => {
    setPageSizeValue(size);
    setPage(1);
  }, []);
  /** First click sorts up, the second down, the third returns to the usual order. */
  const toggleSort = useCallback((key: string) => {
    setSort((current) => (current?.key !== key ? { key, order: "asc" } : current.order === "asc" ? { key, order: "desc" } : null));
    setPage(1);
  }, []);

  return { rows, total, loading, filters, setFilters, sort, toggleSort, page, setPage, pageSize, setPageSize, conditions, reload };
}

/** Ticked rows, kept while the user moves between pages. */
export function useSelection<T>(rows: T[], keyOf: (row: T) => string, isSelectable: (row: T) => boolean = () => true) {
  const [selected, setSelected] = useState<Map<string, T>>(new Map());
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Map(current);
      const row = rows.find((item) => keyOf(item) === id);
      if (!next.delete(id) && row) next.set(id, row);
      return next;
    });
  const toggleAll = (checked: boolean) =>
    setSelected((current) => {
      const next = new Map(current);
      for (const row of rows.filter(isSelectable)) checked ? next.set(keyOf(row), row) : next.delete(keyOf(row));
      return next;
    });
  const clear = useCallback(() => setSelected(new Map()), []);
  return { ids: [...selected.keys()], items: [...selected.values()], toggle, toggleAll, clear };
}

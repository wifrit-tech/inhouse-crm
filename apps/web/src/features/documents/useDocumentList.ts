"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useBatchList } from "@/features/batches/hooks";
import { EMPTY_FILTERS } from "@/features/batches/types";
import type { BatchQuery } from "@/lib/api";
import { extraQuery, NO_FILTERS, type ExtraFilters } from "./DocumentFilters";
import { forgetList, rememberedList, rememberList } from "./list-return";

/** One list of this module: filters, sorting, pages and hidden columns. After Back from a student it opens as it was left. */
export function useDocumentList<T>(fetchPage: (query: BatchQuery) => Promise<unknown>, first: Partial<ExtraFilters> = {}, firstHidden: string[] = []) {
  const pathname = usePathname(), userId = useAuth().session?.user.id;
  const [start] = useState(() => rememberedList(pathname, userId));
  useEffect(forgetList, []);
  const [extra, setExtra] = useState<ExtraFilters>(start?.extra ?? { ...NO_FILTERS, ...first });
  const [hidden, setHidden] = useState<string[]>(start?.hidden ?? firstHidden);
  const [failed, setFailed] = useState(false);
  const chosen = useMemo(() => extraQuery(extra), [extra]);

  const fetchChosen = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await fetchPage({ ...query, ...chosen });
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [chosen, fetchPage]);
  const list = useBatchList<T>(fetchChosen, true, start);
  const { filters, setFilters, setPage } = list;

  const change = ({ branchIds, search, extra: values }: { branchIds?: string[]; search?: string; extra?: Partial<ExtraFilters> }) => {
    if (branchIds || search !== undefined) setFilters({ ...filters, ...(branchIds ? { branchIds } : {}), ...(search !== undefined ? { search } : {}) });
    if (values) setExtra((current) => ({ ...current, ...values }));
    setPage(1);
  };
  return {
    ...list,
    conditions: { ...list.conditions, ...chosen },
    hidden,
    setHidden,
    failed,
    change,
    remember: () => userId && rememberList(pathname, userId, { filters, sort: list.sort, page: list.page, pageSize: list.pageSize, extra, hidden }),
    filterProps: {
      branchIds: filters.branchIds,
      search: filters.search,
      extra,
      onChange: change,
      onClear: () => {
        setFilters(EMPTY_FILTERS);
        setExtra((current) => ({ ...NO_FILTERS, status: current.status }));
      },
    },
  };
}

export const emptyText = (failed: boolean, what: string) => ({
  emptyTitle: failed ? "The list could not be loaded" : `No ${what} found`,
  emptyDescription: failed ? "Check your connection. The list tries again on its own every few seconds." : "Change the filters and try again.",
});

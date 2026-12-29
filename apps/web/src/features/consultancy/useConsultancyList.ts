"use client";

import { useCallback, useMemo, useState } from "react";
import { useToast } from "@/components/ui/ToastProvider";
import { useBatchList } from "@/features/batches/hooks";
import { errorText } from "@/features/batches/types";
import type { BatchQuery } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { consultancyApi, EMPTY_FILTERS, EMPTY_REFERENCE, filterQuery, type ConsultancyReference, type StudentFilterValues } from "./types";

/** Filters, cards and rows of a Consultancy list. Pass functions that stay the same on every render. */
export function useConsultancyList<Row, Summary>(fetchRows: (query: BatchQuery) => Promise<unknown>, fetchSummary: (query: BatchQuery) => Promise<unknown>) {
  const toast = useToast();
  const [draft, setDraft] = useState<StudentFilterValues>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<StudentFilterValues>(EMPTY_FILTERS);
  const [reference, setReference] = useState<ConsultancyReference>(EMPTY_REFERENCE);
  const [summary, setSummary] = useState<Summary | null>(null);

  const conditions = useMemo(() => filterQuery(applied), [applied]);
  const fetchPage = useCallback((query: BatchQuery) => fetchRows({ ...query, ...conditions }), [conditions, fetchRows]);
  const list = useBatchList<Row>(fetchPage);
  const { setPage } = list;

  const loadSummary = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<Summary>(await fetchSummary(conditions));
      if (run.isCurrent()) setSummary(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the totals", errorText(error));
    }
  }, [conditions, fetchSummary, toast]);
  const reloadSummary = useLiveData(loadSummary);
  const loadReference = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<ConsultancyReference>(await consultancyApi.referenceData());
      if (run.isCurrent()) setReference(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the filter options", errorText(error));
    }
  }, [toast]);
  useLiveData(loadReference);

  const apply = (values: StudentFilterValues) => {
    setDraft(values);
    setApplied(values);
    setPage(1);
  };
  return { draft, setDraft, applied, apply, reference, summary, reloadSummary, list, exportConditions: { ...list.conditions, ...conditions } };
}

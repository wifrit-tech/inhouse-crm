"use client";

import { useCallback, useState } from "react";
import { errorText } from "@/features/batches/types";
import { ApiError, unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { documentsApi, type DocumentReference } from "./types";

/** One reply of the API, kept fresh. Wrap `fetch` in useCallback. A failed background refresh keeps the data on the screen. */
export function useDocumentData<T>(fetch: () => Promise<unknown>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const reply = unwrapData<T>(await fetch());
      if (!run.isCurrent()) return;
      setData(reply);
      setError("");
    } catch (failure) {
      if (!run.isCurrent()) return;
      // The student may have been cancelled or moved to another branch while the page was open.
      const gone = failure instanceof ApiError && [403, 404].includes(failure.status);
      if (gone) setData(null);
      if (gone || run.kind !== "background") setError(errorText(failure));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [fetch]);
  const reload = useLiveData(load);
  return { data, error, loading, reload };
}

const EMPTY: DocumentReference = { branches: [], courses: [], batches: [], types: [] };
/** Branches, courses, batches and document types for the filters. */
export const useDocumentReference = () => useDocumentData<DocumentReference>(documentsApi.referenceData).data ?? EMPTY;

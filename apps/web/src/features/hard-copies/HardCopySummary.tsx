"use client";

import React, { useCallback } from "react";
import { HARD_COPY_LABELS, MANDATORY_HARD_COPIES, OPTIONAL_HARD_COPIES } from "@crm/shared/hard-copies";
import { Card } from "@/components/ui/Card";
import { LoadError } from "@/features/documents/LoadError";
import { percent } from "@/features/documents/ReportParts";
import { useDocumentData } from "@/features/documents/useDocumentData";
import type { BatchQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { hardCopiesApi, type HardCopySummary as Summary } from "./types";

const GROUPS = [
  { title: "Mandatory", documents: MANDATORY_HARD_COPIES, columns: "lg:col-span-2 lg:grid-cols-2" },
  { title: "Optional", documents: OPTIONAL_HARD_COPIES, columns: "lg:col-span-3 lg:grid-cols-3" },
];

/** Document-wise: how many of the students below handed in each document. Keep `conditions` the same object between renders. */
export function HardCopySummary({ conditions }: { conditions: BatchQuery }) {
  const fetch = useCallback(() => hardCopiesApi.summary(conditions), [conditions]);
  const { data, error, loading, reload } = useDocumentData<Summary>(fetch);
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  return (
    <Card className="mb-4 p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">Document-wise</h2>
        <p className="text-xs text-ink-muted">{data ? `${data.students} ${data.students === 1 ? "student" : "students"}` : loading ? "Loading…" : ""}</p>
      </div>
      <div className="grid gap-x-3 gap-y-4 lg:grid-cols-5">
        {GROUPS.map(({ title, documents, columns }) => (
          <section key={title} aria-label={title} className={cn("grid grid-cols-2 content-start gap-3", columns)}>
            <h3 className="col-span-full text-xs font-medium text-ink-secondary">{title}</h3>
            {documents.map((document) => {
              const item = data?.documents.find((row) => row.document === document), share = item && data ? percent(item.received, data.students) : 0;
              return (
                <div key={document} className="rounded-lg border border-borderline p-3">
                  <p className="text-xs font-medium text-ink-secondary">{HARD_COPY_LABELS[document]}</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-ink">{item?.received ?? "—"}<span className="ml-1 text-xs font-normal text-ink-muted">received</span></p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${share}% received`}>
                    <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${share}%` }} />
                  </div>
                  <p className="mt-1.5 text-xs text-ink-muted">{item?.notReceived ?? "—"} not received</p>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </Card>
  );
}

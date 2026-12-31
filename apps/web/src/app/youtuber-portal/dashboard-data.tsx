"use client";

import { useCallback, useState } from "react";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { Column } from "@/components/ui/DataTable";
import { youTubersApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { formatDate } from "@/lib/cn";
import type { YouTuberDashboard } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export const leadColumns: Column<YouTuberDashboard["leads"][number]>[] = [
  { key: "name", header: "Student", render: (r) => <span className="font-medium text-ink">{r.name || "Unnamed"}</span> },
  { key: "state", header: "State", render: (r) => r.state || "—" },
  { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
  { key: "created", header: "Added On", render: (r) => formatDate(r.createdAt) },
];

/** The numbers and the newest students come from the same request. */
export function useYouTuberDashboard() {
  const [data, setData] = useState<YouTuberDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const next = unwrapData<YouTuberDashboard>(await youTubersApi.dashboard());
      if (!run.isCurrent()) return;
      setData(next);
      setError("");
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      setError(err instanceof Error ? err.message : "Could not load your dashboard. Please try again.");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, []);
  const reload = useLiveData(load);
  return { data, loading, error, reload };
}

/** Shown until the first answer arrives. */
export function LoadState({ error, onRetry }: { error: string; onRetry: () => Promise<void> }) {
  if (!error) return <p className="py-12 text-center text-sm text-ink-muted">Loading…</p>;
  return (
    <Card className="p-6 text-center">
      <p role="alert" className="text-sm text-rose-600">{error}</p>
      <Button className="mt-4" variant="secondary" onClick={() => void onRetry()}>Try Again</Button>
    </Card>
  );
}

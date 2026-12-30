import React from "react";
import { cn } from "@/lib/cn";

/** Rounded, but 0% and 100% only when they are exact. */
export const percent = (value: number, total: number) =>
  !total || !value ? 0 : value >= total ? 100 : Math.min(99, Math.max(1, Math.round((value / total) * 100)));
export const share = (value: number, total: number) => `${value}/${total} (${percent(value, total)}%)`;

/** A count that needs attention stands out only when there is something to do. */
export function CountMark({ value, tone }: { value: number; tone: "amber" | "rose" }) {
  if (!value) return <span className="text-ink-muted">0</span>;
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
      <span className={cn("h-2 w-2 rounded-full", tone === "amber" ? "bg-amber-400" : "bg-rose-500")} aria-hidden />
      {value}
    </span>
  );
}

export interface Segment { label: string; value: number; className: string }

/** Parts of a whole in one bar. The numbers are in the legend below it, so the colours are never the only sign. */
export function SegmentBar({ segments, total, label }: { segments: Segment[]; total: number; label: string }) {
  return (
    <div>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-50" role="img" aria-label={`${label}: ${segments.map((item) => `${item.label} ${item.value}`).join(", ")}`}>
        {segments.filter(({ value }) => value > 0).map((item) => (
          <div key={item.label} title={`${item.label}: ${share(item.value, total)}`} className={cn("min-w-1", item.className)} style={{ flexGrow: item.value, flexBasis: 0 }} />
        ))}
      </div>
      <ul className="mt-3 grid grid-cols-3 gap-3">
        {segments.map((item) => (
          <li key={item.label} className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs text-ink-secondary"><span className={cn("h-2 w-2 shrink-0 rounded-full", item.className)} aria-hidden />{item.label}</p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{item.value} <span className="font-normal text-ink-muted">{percent(item.value, total)}%</span></p>
          </li>
        ))}
      </ul>
    </div>
  );
}

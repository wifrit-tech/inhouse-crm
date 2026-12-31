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

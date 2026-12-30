import React from "react";
import { cn } from "@/lib/cn";

export function ProgressBar({ value, total, label, tone }: { value: number; total: number; label: string; tone: "brand" | "emerald" }) {
  return (
    <div className="min-w-24">
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={value}>
        <div className={cn("h-full rounded-full", tone === "brand" ? "bg-brand" : "bg-emerald-500")} style={{ width: `${total ? Math.min(100, (value / total) * 100) : 0}%` }} />
      </div>
      <p className="mt-1 whitespace-nowrap text-xs text-ink-secondary">{label}</p>
    </div>
  );
}

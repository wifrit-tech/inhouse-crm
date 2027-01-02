"use client";

import React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

const TONES = {
  indigo: "bg-indigo-50 text-indigo-600",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  sky: "bg-sky-50 text-sky-600",
  rose: "bg-rose-50 text-rose-600",
};
export interface StatCard {
  label: string;
  /** Undefined while it loads. */
  value: number | undefined;
  hint?: string;
  icon: LucideIcon;
  tone: keyof typeof TONES;
  href: string;
}

/** The numbers above a list. Each one opens the list it counts. `onOpen` lets the page drop its filters, so the list shows the same number. */
export function StatCards({ label, cards, current, failed, onOpen }: {
  label: string;
  cards: StatCard[];
  /** The address of the list on the screen. */
  current: string;
  failed: boolean;
  onOpen: () => void;
}) {
  return (
    <nav aria-label={label} className="mb-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
      {cards.map(({ label: name, value, hint, icon: Icon, tone, href }) => {
        const active = href === current;
        return (
          <Link
            key={name}
            href={href}
            scroll={false}
            onClick={onOpen}
            aria-current={active ? "true" : undefined}
            className={cn(
              "group rounded-card border bg-surface p-3 shadow-card transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 motion-reduce:transform-none motion-reduce:transition-none sm:p-4",
              active ? "border-brand ring-1 ring-brand/30" : "border-borderline",
            )}
          >
            <span className="flex items-start justify-between gap-2">
              <span className={cn("text-xs font-medium leading-snug", active ? "text-brand" : "text-ink-secondary")}>{name}</span>
              <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg sm:h-8 sm:w-8", TONES[tone])}><Icon className="h-4 w-4" aria-hidden /></span>
            </span>
            {value === undefined && !failed
              ? <span className="mt-1.5 block h-7 w-12 animate-pulse rounded bg-slate-100" role="status" aria-label="Loading" />
              : <span className="mt-1 block text-2xl font-bold tabular-nums tracking-tight text-ink">{value ?? "—"}</span>}
            <span className="mt-0.5 block min-h-4 text-xs text-ink-muted">{hint}</span>
          </Link>
        );
      })}
    </nav>
  );
}

"use client";

import React from "react";
import { KpiCard } from "@/components/ui/Card";
import { cn } from "@/lib/cn";

export interface StatusCard {
  label: string;
  /** The status this card filters by. Empty for all students. */
  feeStatus: string;
  value: number | undefined;
  hint?: string;
  tone: "indigo" | "emerald" | "amber" | "rose";
  icon: React.ReactNode;
}

/** Totals that also filter the list when clicked. */
export function StatusCards({ cards, chosen, onChoose, className }: { cards: StatusCard[]; chosen: string; onChoose: (feeStatus: string) => void; className: string }) {
  return (
    <div className={cn("mb-4 grid gap-3", className)}>
      {cards.map(({ label, feeStatus, value, hint, tone, icon }) => (
        <button
          key={label}
          type="button"
          aria-pressed={chosen === feeStatus}
          onClick={() => onChoose(feeStatus)}
          className={cn("rounded-card text-left transition focus:outline-none focus:ring-2 focus:ring-brand/25", chosen === feeStatus && "ring-2 ring-brand/40")}
        >
          <KpiCard label={label} value={value ?? "—"} hint={hint} tone={tone} icon={icon} />
        </button>
      ))}
    </div>
  );
}

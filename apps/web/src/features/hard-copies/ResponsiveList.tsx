"use client";

import React from "react";
import { Inbox } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column, type TableSort } from "@/components/ui/DataTable";
import { cn } from "@/lib/cn";

/** The button stays in view while a wide table is scrolled. */
const ACTION = "sticky right-0 bg-white shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.15)]";

/** A table from tablet size on, and cards on a phone, so nobody has to scroll sideways. */
export function ResponsiveList<T>({ columns, rows, rowKey, loading, sort, onSort, card, empty }: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading: boolean;
  sort?: TableSort | null;
  onSort?: (key: string) => void;
  card: (row: T) => React.ReactNode;
  empty: { title: string; description: string; action?: React.ReactNode };
}) {
  if (!rows.length)
    return loading ? (
      <Card className="divide-y divide-borderline">
        <p className="sr-only" role="status">Loading…</p>
        {[0, 1, 2, 3].map((line) => (
          <div key={line} className="flex animate-pulse items-center gap-4 p-4" aria-hidden>
            <div className="min-w-0 flex-1 space-y-2"><div className="h-3.5 w-40 max-w-full rounded bg-slate-100" /><div className="h-3 w-64 max-w-full rounded bg-slate-100" /></div>
            <div className="h-8 w-20 rounded-lg bg-slate-100" />
          </div>
        ))}
      </Card>
    ) : (
      <Card className="px-4 py-12 text-center">
        <Inbox className="mx-auto h-8 w-8 text-ink-muted" aria-hidden />
        <p className="mt-3 text-sm font-medium text-ink">{empty.title}</p>
        <p className="mx-auto mt-1 max-w-sm text-xs text-ink-secondary">{empty.description}</p>
        {empty.action && <div className="mt-4">{empty.action}</div>}
      </Card>
    );
  return (
    // The rows stay while the next ones load, so the page does not jump.
    <div aria-busy={loading} className={cn("transition-opacity", loading && "opacity-60")}>
      <div className="hidden md:block">
        <DataTable columns={columns.map((column) => ({ ...column, className: cn("px-2.5", column.key === "actions" && ACTION, column.className) }))} rows={rows} rowKey={rowKey} sort={sort} onSort={onSort} />
      </div>
      <ul className="space-y-3 md:hidden">
        {rows.map((row) => <li key={rowKey(row)}><Card className="space-y-3 p-4">{card(row)}</Card></li>)}
      </ul>
    </div>
  );
}

/** The top of a card: the name, the student ID and what else tells people apart. */
export const CardTitle = ({ name, lines, badge }: { name: string; lines: Array<string | null>; badge?: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-3">
    <div className="min-w-0">
      <p className="break-words text-sm font-semibold text-ink">{name}</p>
      {lines.filter(Boolean).map((line) => <p key={line} className="mt-0.5 break-words text-xs text-ink-secondary">{line}</p>)}
    </div>
    {badge}
  </div>
);

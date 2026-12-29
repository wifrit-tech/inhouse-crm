"use client";

import React from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

export interface Column<T> {
  key: string;
  header: string;
  className?: string;
  /** Lets the user sort by this column. The page must also pass `onSort`. */
  sortKey?: string;
  render: (row: T, index: number) => React.ReactNode;
  /** Smaller lines under the first line. Shown only when the table has `alignRows`. */
  details?: (row: T) => React.ReactNode;
}

export interface TableSort {
  key: string;
  order: "asc" | "desc";
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  selectable?: boolean;
  selectedIds?: string[];
  onToggleRow?: (id: string) => void;
  onToggleAll?: (checked: boolean) => void;
  onRowClick?: (row: T) => void;
  /** Rows that fail this check have no active checkbox. */
  isRowSelectable?: (row: T) => boolean;
  sort?: TableSort | null;
  onSort?: (key: string) => void;
  headerTone?: "default" | "green";
  /** Puts the first line of every cell at the same height, for rows where some cells have more lines. */
  alignRows?: boolean;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your filters or create a new record.",
  selectable,
  selectedIds = [],
  onToggleRow,
  onToggleAll,
  onRowClick,
  isRowSelectable = () => true,
  sort,
  onSort,
  headerTone = "default",
  alignRows = false,
}: DataTableProps<T>) {
  const selectableRows = rows.filter(isRowSelectable);
  const allSelected =
    selectableRows.length > 0 && selectableRows.every((r) => selectedIds.includes(rowKey(r)));
  const green = headerTone === "green";

  return (
    <div className="overflow-hidden rounded-card border border-borderline bg-surface shadow-card">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-borderline text-left text-sm">
          <thead className={green ? "bg-emerald-600" : "bg-slate-50/80"}>
            <tr>
              {selectable && (
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    disabled={!selectableRows.length}
                    onChange={(e) => onToggleAll?.(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand/25"
                    aria-label="Select all rows"
                  />
                </th>
              )}
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={cn(
                    "whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-secondary",
                    green && "text-white",
                    col.className,
                  )}
                  aria-sort={sort && sort.key === col.sortKey ? (sort.order === "asc" ? "ascending" : "descending") : undefined}
                >
                  {onSort && col.sortKey ? (
                    <button
                      type="button"
                      onClick={() => onSort(col.sortKey!)}
                      className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide"
                    >
                      {col.header}
                      {sort?.key !== col.sortKey ? (
                        <ChevronsUpDown className="h-3 w-3 opacity-50" />
                      ) : sort.order === "asc" ? (
                        <ArrowUp className="h-3 w-3" />
                      ) : (
                        <ArrowDown className="h-3 w-3" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-borderline bg-white">
            {loading ? (
              <tr>
                <td
                  colSpan={columns.length + (selectable ? 1 : 0)}
                  className="px-4 py-12 text-center text-ink-secondary"
                >
                  <div className="inline-flex items-center gap-2 text-sm">
                    <Loader2 className="h-4 w-4 animate-spin text-brand" />
                    Loading records…
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + (selectable ? 1 : 0)}
                  className="px-4 py-12 text-center"
                >
                  <p className="text-sm font-medium text-ink">{emptyTitle}</p>
                  <p className="mt-1 text-xs text-ink-muted">{emptyDescription}</p>
                </td>
              </tr>
            ) : (
              rows.map((row, index) => {
                const id = rowKey(row);
                const selected = selectedIds.includes(id);
                return (
                  <tr
                    key={id}
                    onClick={() => onRowClick?.(row)}
                    className={cn(
                      "transition-colors hover:bg-slate-50/80",
                      selected && "bg-brand-soft/45",
                      onRowClick && "cursor-pointer",
                    )}
                  >
                    {selectable && (
                      <td
                        className={cn("px-4 py-3", alignRows && "align-top")}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className={cn(alignRows && "flex h-8 items-center")}>
                          <input
                            type="checkbox"
                            checked={selected}
                            disabled={!isRowSelectable(row)}
                            onChange={() => onToggleRow?.(id)}
                            className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand/25 disabled:opacity-40"
                            aria-label={`Select row ${id}`}
                          />
                        </div>
                      </td>
                    )}
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={cn("px-4 py-3 text-sm text-ink", alignRows && "whitespace-nowrap align-top", col.className)}
                      >
                        {alignRows ? (
                          <>
                            <div className="flex h-8 items-center">{col.render(row, index)}</div>
                            {col.details && <div className="mt-1 space-y-1 text-xs leading-4 text-ink-muted">{col.details(row)}</div>}
                          </>
                        ) : (
                          col.render(row, index)
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

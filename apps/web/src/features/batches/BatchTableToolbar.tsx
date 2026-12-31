"use client";

import React, { useEffect, useRef, useState } from "react";
import { Columns3, Download } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi, type BatchQuery } from "@/lib/api";
import { saveBlob } from "@/lib/api-client";
import { errorText, type StudentListName } from "./types";

export interface BatchColumn<T> extends Column<T> {
  /** Columns such as # and Actions are always shown and never exported. */
  fixed?: boolean;
  /** One column on the screen can hold several columns of the file. */
  exportKeys?: string[];
}

const FORMATS = [["xlsx", "Excel"], ["csv", "CSV"], ["pdf", "PDF"]] as const;

function Menu({ label, icon, disabled, children }: { label: string; icon: React.ReactNode; disabled?: boolean; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);
  return (
    <div ref={box} className="relative" onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <Button size="sm" variant="secondary" icon={icon} loading={disabled} aria-expanded={open} onClick={() => setOpen((current) => !current)}>{label}</Button>
      {open && <div className="absolute right-0 z-30 mt-1 max-h-72 w-52 overflow-y-auto rounded-lg border border-borderline bg-white p-1.5 shadow-floating">{children(() => setOpen(false))}</div>}
    </div>
  );
}

interface ToolbarProps<T> {
  columns: BatchColumn<T>[];
  hidden: string[];
  onHidden: (hidden: string[]) => void;
  conditions: BatchQuery;
  total: number;
  canExport: boolean;
  children?: React.ReactNode;
}

export function BatchTableToolbar<T>({ list, ...props }: ToolbarProps<T> & { list: "batches" | StudentListName }) {
  return <TableToolbar {...props} fileName={`batch-${list}`} exportPath={(query) => batchesApi.exportPath(list, query)} />;
}

/** Row count, column choice and export of any server-side list. */
export function TableToolbar<T>({ fileName, exportPath, columns, hidden, onHidden, conditions, total, canExport, children }: ToolbarProps<T> & {
  fileName: string;
  exportPath: (query: BatchQuery) => string;
}) {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const optional = columns.filter(({ fixed }) => !fixed);

  const exportAs = async (format: string) => {
    setExporting(true);
    try {
      const shown = optional.filter(({ key }) => !hidden.includes(key)).flatMap(({ key, exportKeys }) => exportKeys ?? [key]);
      await saveBlob(exportPath({ ...conditions, format, columns: shown.join(",") }), `${fileName}.${format}`);
    } catch (error) {
      toast.error("Export failed", errorText(error));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-ink-secondary">{total} {total === 1 ? "record" : "records"}</span>
        {children}
      </div>
      <div className="flex items-center gap-2">
        <Menu label="Columns" icon={<Columns3 className="h-3.5 w-3.5" />}>
          {() => optional.map(({ key, header }) => {
            const shown = !hidden.includes(key);
            return (
              <label key={key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-subtle">
                <input
                  type="checkbox"
                  checked={shown}
                  // At least one column stays, so the table and the export are never empty.
                  disabled={shown && hidden.length >= optional.length - 1}
                  onChange={() => onHidden(shown ? [...hidden, key] : hidden.filter((item) => item !== key))}
                  className="rounded border-slate-300 text-brand"
                />
                {header}
              </label>
            );
          })}
        </Menu>
        {canExport && (
          <Menu label="Export" disabled={exporting} icon={<Download className="h-3.5 w-3.5" />}>
            {(close) => FORMATS.map(([format, label]) => (
              <button
                key={format}
                type="button"
                onClick={() => {
                  close();
                  void exportAs(format);
                }}
                className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-subtle"
              >
                {label}
              </button>
            ))}
          </Menu>
        )}
      </div>
    </div>
  );
}

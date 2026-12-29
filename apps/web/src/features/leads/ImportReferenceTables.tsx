"use client";

import React, { useCallback, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { apiRequest } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

interface ReferenceRow {
  id: string;
  name: string;
}

/** `type` is the first column of the reference file. */
const TABLES = [
  { type: "Lead Source", title: "Lead Source", nameHeader: "Lead Source", idHeader: "Source Id" },
  { type: "Branch", title: "Branch List", nameHeader: "Branch Name", idHeader: "Branch Id" },
  { type: "State", title: "State List", nameHeader: "State Name", idHeader: "State Id" },
] as const;

/** Reads the reference file, where every cell is quoted. The columns are Type, Name, Id and State Id. */
function parseReferenceCsv(csv: string): Record<string, ReferenceRow[]> {
  const lines: string[][] = [[]];
  for (const [, cell, end] of csv.matchAll(/"((?:[^"]|"")*)"(,|\r?\n|$)/g)) {
    // The API puts ' before values that a spreadsheet could read as a formula.
    lines[lines.length - 1]!.push(cell!.replaceAll('""', '"').replace(/^'(?=[=+\-@\t\r])/, ""));
    if (end !== ",") lines.push([]);
  }
  const groups: Record<string, ReferenceRow[]> = {};
  for (const [type, name, id] of lines.slice(1)) {
    if (type && id) (groups[type] ??= []).push({ id, name: name ?? "" });
  }
  return groups;
}

/** The sources, branches and states an import accepts, taken from the existing reference download. */
export function ImportReferenceTables() {
  const [groups, setGroups] = useState<Record<string, ReferenceRow[]> | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useLiveData(useCallback(async (run: LiveRun) => {
    try {
      const csv = await apiRequest<string>("/api/crm/leads/import/reference-data");
      if (!run.isCurrent()) return;
      setGroups(parseReferenceCsv(csv));
      setFailed(false);
    } catch {
      if (run.isCurrent() && run.kind !== "background") setFailed(true);
    }
  }, []));

  if (failed && !groups) {
    return (
      <Card className="mb-6 flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm text-ink-secondary">The source, branch and state lists could not be loaded.</p>
        <Button size="sm" variant="secondary" onClick={() => void reload()}>Try again</Button>
      </Card>
    );
  }

  return (
    <div className="mb-6">
      <p className="mb-3 text-xs text-ink-secondary">
        In your file, write the source, branch and state names exactly as shown here.
      </p>
      <div className="grid items-start gap-5 lg:grid-cols-3">
        {TABLES.map(({ type, title, nameHeader, idHeader }) => {
          const rows = groups?.[type] ?? [];
          return (
            <Card key={type} className="overflow-hidden">
              <h2 className="border-b border-borderline px-4 py-3 text-sm font-semibold text-ink">{title}</h2>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs font-semibold text-ink-secondary">
                    <tr>
                      <th className="w-10 px-4 py-2.5">#</th>
                      <th className="px-2 py-2.5">{nameHeader}</th>
                      <th className="px-4 py-2.5 text-right">{idHeader}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borderline">
                    {rows.map((row, index) => (
                      <tr key={row.id}>
                        <td className="px-4 py-2.5 text-xs text-ink-muted">{index + 1}</td>
                        <td className="px-2 py-2.5 text-ink">{row.name}</td>
                        <td className="break-all px-4 py-2.5 text-right font-mono text-[11px] text-ink-secondary">{row.id}</td>
                      </tr>
                    ))}
                    {!rows.length && (
                      <tr>
                        <td colSpan={3} className="px-4 py-8 text-center text-xs text-ink-muted">
                          {groups ? "Nothing to show yet." : "Loading…"}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { BellPlus, Eye } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column, type TableSort } from "@/components/ui/DataTable";
import type { LeadReportRow } from "@/lib/types";
import { useLeadOptions } from "./leadOptions";
import { REPORT_STATUS, shortLeadId, statusDetail, uploadDate } from "./lead-report";

const text = (key: "counsellor" | "source" | "branch" | "fatherName" | "phone" | "country" | "state", header: string): Column<LeadReportRow> => ({
  key,
  header,
  sortKey: key,
  className: "whitespace-nowrap",
  render: (row) => row[key] || "—",
});

export function LeadReportTable({ rows, loading, firstNumber, sort, onSort, onView, onRemind }: {
  rows: LeadReportRow[];
  loading: boolean;
  /** Number of the first row, so counting goes on from page to page. */
  firstNumber: number;
  sort: TableSort;
  onSort: (key: string) => void;
  onView: (row: LeadReportRow) => void;
  /** Left out for users who may not update leads. */
  onRemind?: (row: LeadReportRow) => void;
}) {
  const statuses = useLeadOptions(rows)?.statuses;
  const columns: Column<LeadReportRow>[] = [
    { key: "number", header: "#", render: (_row, index) => firstNumber + index },
    { key: "leadId", header: "Lead ID", render: (row) => <span className="font-mono text-xs" title={row.id}>{shortLeadId(row.id)}</span> },
    text("counsellor", "Counsellor"),
    text("source", "Source"),
    text("branch", "Branch"),
    { key: "name", header: "Student Name", sortKey: "name", className: "whitespace-nowrap", render: (row) => <span className="font-medium">{row.name || "Unnamed"}</span> },
    text("fatherName", "Father Name"),
    text("phone", "Mobile"),
    text("country", "Country"),
    text("state", "State"),
    { key: "createdAt", header: "Upload Date", sortKey: "createdAt", className: "whitespace-nowrap", render: (row) => uploadDate(row.createdAt) },
    {
      key: "status",
      header: "Status",
      sortKey: "status",
      render: (row) => (
        <>
          <Badge tone={REPORT_STATUS[row.status].tone}>{REPORT_STATUS[row.status].label}</Badge>
          {statusDetail(row, statuses) && <p className="mt-1 pl-1 text-xs text-ink-muted">{statusDetail(row, statuses)}</p>}
        </>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (row) => (
        <div className="flex gap-2 whitespace-nowrap">
          <Button size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => onView(row)}>View</Button>
          {onRemind && <Button size="sm" variant="soft" icon={<BellPlus className="h-3.5 w-3.5" />} onClick={() => onRemind(row)}>Add Reminder</Button>}
        </div>
      ),
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      loading={loading}
      sort={sort}
      onSort={onSort}
      emptyTitle="No leads found"
      emptyDescription="Change the filters or the search, or press Reset."
    />
  );
}

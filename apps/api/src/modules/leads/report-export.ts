import type { z } from "zod";
import type { leadReportExportQuerySchema } from "@crm/shared";
import { buildExport } from "../batches/export.js";
import { LeadApiError } from "./http.js";
import { readReportRows, type LeadReportRow, type LeadReportStatus } from "./report-service.js";
import type { RequestActor } from "./service.js";

/** A file is built in memory. Excel needs far more of it than CSV for each row. */
const MAX_ROWS = { xlsx: 50_000, csv: 200_000 } as const;

const STATUS_LABELS: Record<LeadReportStatus, string> = {
  FOLLOW_UP: "In Follow-up",
  UNTOUCHED: "Un-Touched",
  REGISTERED: "Registration Done",
  CANCELLED: "Cancel",
};
const indiaDay = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

const COLUMNS: Array<{ header: string; width: number; value: (row: LeadReportRow) => string | null }> = [
  { header: "Lead ID", width: 12, value: (r) => r.id.slice(-8).toUpperCase() },
  { header: "Counsellor", width: 20, value: (r) => r.counsellor },
  { header: "Source", width: 18, value: (r) => r.source },
  { header: "Branch", width: 18, value: (r) => r.branch },
  { header: "Student Name", width: 24, value: (r) => r.name },
  { header: "Father Name", width: 22, value: (r) => r.fatherName },
  { header: "Mobile", width: 16, value: (r) => r.phone },
  { header: "Country", width: 14, value: (r) => r.country },
  { header: "State", width: 18, value: (r) => r.state },
  { header: "Upload Date", width: 13, value: (r) => indiaDay.format(r.createdAt).replaceAll("/", "-") },
  { header: "Status", width: 18, value: (r) => STATUS_LABELS[r.status] },
];

export const reportSheet = (rows: readonly LeadReportRow[], firstNumber = 1) => ({
  title: "Lead Report",
  columns: [{ header: "#", width: 7 }, ...COLUMNS.map(({ header, width }) => ({ header, width }))],
  cells: rows.map((row, index) => [firstNumber + index, ...COLUMNS.map(({ value }) => value(row) ?? "")]),
});

export const exportLeadReport = async (
  actor: RequestActor,
  exportScope: RequestActor["scope"],
  { format, ...input }: z.infer<typeof leadReportExportQuerySchema>,
) => {
  const limit = MAX_ROWS[format];
  const { total, rows } = await readReportRows(actor, exportScope, input, limit);
  if (total > limit)
    throw new LeadApiError(
      413,
      "EXPORT_TOO_LARGE",
      `This export has more than ${limit.toLocaleString("en-IN")} leads. Use the filters to make it smaller${format === "xlsx" ? ", or export as CSV" : ""}.`,
    );
  return {
    ...(await buildExport(format, reportSheet(rows, input.page ? (input.page - 1) * input.limit + 1 : 1))),
    fileName: input.page ? `lead-report-page-${input.page}.${format}` : `lead-report.${format}`,
  };
};

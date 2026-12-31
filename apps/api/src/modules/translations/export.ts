import { assertExportSize, buildExport, MAX_ROWS, shortLeadId, toSheet, type ExportColumn, type ExportFormat } from "../batches/export.js";
import type { TranslationFilters } from "./filters.js";
import { listTranslations, type TranslationRow } from "./list.js";

/** Such as 16-12-2026 02:58 AM, in India time. */
export const shownMoment = (date: Date) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })
      .formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute} ${parts.dayPeriod}`;
};

const status = (row: TranslationRow) => {
  if (row.status === "PENDING") return "Pending Apply";
  const at = row.status === "RECEIVED" ? row.receivedAt : row.appliedAt;
  return [row.status === "RECEIVED" ? "Received" : "Applied", at && shownMoment(at)].filter(Boolean).join(" ");
};

const COLUMNS: ExportColumn<TranslationRow>[] = [
  { key: "leadId", header: "Lead ID", width: 12, value: (r) => shortLeadId(r.leadId) },
  { key: "counsellor", header: "Counsellor", width: 18, value: (r) => r.counsellor },
  { key: "source", header: "Source", width: 16, value: (r) => r.source },
  { key: "branch", header: "Branch", width: 14, value: (r) => r.branch },
  { key: "age", header: "Age", width: 13, value: (r) => r.age },
  { key: "registrationId", header: "Student ID", width: 15, value: (r) => r.registrationId },
  { key: "fullName", header: "Student Name", width: 22, value: (r) => r.fullName },
  { key: "fatherName", header: "Father Name", width: 20, value: (r) => r.fatherName },
  { key: "phone", header: "Mobile", width: 14, value: (r) => r.phone },
  { key: "country", header: "Country", width: 13, value: (r) => r.country },
  { key: "college", header: "College", width: 30, value: (r) => r.college },
  { key: "collegeType", header: "College Type", width: 12, value: (r) => (r.collegeType ? { SELF: "Self", OTHER: "Other" }[r.collegeType] : null) },
  { key: "translator", header: "Send to Translator", width: 18, value: (r) => r.translator },
  { key: "status", header: "Apply Status", width: 26, value: status },
];

/** Exports everything that matches the filters, not only the page on the screen. */
export const exportTranslations = async (organizationId: string, filters: TranslationFilters, format: ExportFormat, columns?: readonly string[]) => {
  const { rows, total } = await listTranslations(organizationId, filters, { limit: MAX_ROWS, offset: 0 });
  assertExportSize(total);
  return { ...(await buildExport(format, toSheet("Document Translation", COLUMNS, rows, columns))), fileName: `document-translation.${format}` };
};

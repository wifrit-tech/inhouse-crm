import type { BadgeTone } from "@/components/ui/Badge";
import type { LeadOption, LeadReportRow, LeadReportStatus } from "@/lib/types";
import { optionName } from "./leadOptions";

export const REPORT_STATUS: Record<LeadReportStatus, { label: string; tone: BadgeTone }> = {
  FOLLOW_UP: { label: "In Follow-up", tone: "sky" },
  UNTOUCHED: { label: "Un-Touched", tone: "amber" },
  REGISTERED: { label: "Registration Done", tone: "emerald" },
  CANCELLED: { label: "Cancel", tone: "rose" },
};

export interface ReportFilters {
  sources: string[];
  branchIds: string[];
  counsellorIds: string[];
  stateIds: string[];
  statuses: string[];
  from: string;
  to: string;
}
export const EMPTY_REPORT_FILTERS: ReportFilters = { sources: [], branchIds: [], counsellorIds: [], stateIds: [], statuses: [], from: "", to: "" };

export const filterQuery = (filters: ReportFilters) =>
  Object.fromEntries(Object.entries(filters).map(([key, value]) => [key, (Array.isArray(value) ? value.join(",") : value) || undefined]));

/** Leads have no short number, so the end of the internal ID is shown, as on the Batch pages. */
export const shortLeadId = (id: string) => id.slice(-8).toUpperCase();

/** The day in India, whatever the computer's own time zone. */
export const uploadDate = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value)).replaceAll("/", "-");

/** The lead's own status, shown only when the card name does not already say it. */
export const statusDetail = ({ status, leadStatus, statusOption }: LeadReportRow, statuses: LeadOption[] | undefined) =>
  statusOption && status !== "REGISTERED" ? statusOption.label
    : (status === "FOLLOW_UP" && leadStatus !== "FOLLOW_UP") || status === "CANCELLED" ? optionName(statuses, leadStatus) : "";

const HEADERS = ["#", "Lead ID", "Counsellor", "Source", "Branch", "Student Name", "Father Name", "Mobile", "Country", "State", "Upload Date", "Status"];

/** The rows on the screen as plain text, for Copy and Print. */
export const reportTable = (rows: LeadReportRow[], firstNumber: number) => [
  HEADERS,
  ...rows.map((row, index) =>
    [firstNumber + index, shortLeadId(row.id), row.counsellor, row.source, row.branch, row.name, row.fatherName, row.phone, row.country, row.state, uploadDate(row.createdAt), REPORT_STATUS[row.status].label]
      .map((value) => String(value ?? ""))),
];

/** Pasted cells must not run as formulas or break into extra cells. A phone number such as +91… is safe as it is. */
const PHONE = /^\+[\d\s-]+$/;
export const toClipboardText = (table: string[][]) =>
  table.map((line) => line.map((cell) => cell.replace(/[\t\r\n]+/g, " ")).map((cell) => (PHONE.test(cell) ? cell : cell.replace(/^\s*(?=[=+\-@])/, "'"))).join("\t")).join("\n");

const PRINT_STYLE = `
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: Arial, sans-serif; color: #0f172a; }
  h1 { font-size: 16px; margin: 0 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
  th { background: #eef2ff; }
  tr { break-inside: avoid; }
`;

/** Prints only the table, through a hidden frame. Values are set as text, so nothing in a name can run as code. */
export function printTable(title: string, table: string[][], css = PRINT_STYLE) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.setAttribute("aria-hidden", "true");
  document.body.appendChild(frame);
  const page = frame.contentDocument;
  const view = frame.contentWindow;
  if (!page || !view) {
    frame.remove();
    throw new Error("The browser did not allow printing.");
  }
  page.title = title;
  const style = page.createElement("style");
  style.textContent = css;
  page.head.appendChild(style);
  const heading = page.createElement("h1");
  heading.textContent = title;
  const element = page.createElement("table");
  const sections = { th: element.createTHead(), td: element.createTBody() };
  table.forEach((line, index) => {
    const tag = index ? "td" : "th";
    const row = sections[tag].insertRow();
    for (const value of line) {
      const cell = page.createElement(tag);
      cell.textContent = value;
      row.appendChild(cell);
    }
  });
  page.body.append(heading, element);
  view.addEventListener("afterprint", () => setTimeout(() => frame.remove()));
  view.focus();
  view.print();
}

import PDFDocument from "pdfkit";
import writeXlsxFile from "write-excel-file/node";
import { ApiError } from "../../lib/errors.js";
import { csvCell } from "../leads/import-service.js";
import type { BatchFilters } from "./filters.js";
import { batchLabel } from "./service.js";
import {
  listBatches,
  listBatchStudents,
  type BatchRow,
  type BatchStudentRow,
  type StudentList,
} from "./student-list.js";

export type ExportFormat = "xlsx" | "csv" | "pdf";
/** Building a file holds every row in memory, and a longer PDF would not be readable. */
const MAX_ROWS = 5000;

interface ExportColumn<T> {
  key: string;
  header: string;
  width: number;
  value: (row: T) => string | number | null;
}

const shownDate = (date: Date | null, timeZone: "UTC" | "Asia/Kolkata") =>
  date
    ? new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone,
      })
        .format(date)
        .replaceAll("/", "-")
    : "";
/** Calendar dates have no time. Moments are shown on their day in India. */
const calendarDay = (date: Date | null) => shownDate(date, "UTC");
const momentDay = (date: Date | null) => shownDate(date, "Asia/Kolkata");
const step = (done: boolean, doneLabel: string, detail: string) =>
  [done ? doneLabel : "Pending", detail].filter(Boolean).join(", ");
/** Leads have no short number, so the end of the internal ID is shown, as on the screen. */
const shortLeadId = (id: string | null) =>
  id ? id.slice(-8).toUpperCase() : "";

const BATCH_COLUMNS: ExportColumn<BatchRow>[] = [
  { key: "batchNo", header: "Batch No", width: 12, value: (r) => r.batchNo },
  { key: "name", header: "Batch Name", width: 28, value: (r) => r.name },
  {
    key: "college",
    header: "University/College",
    width: 36,
    value: (r) => r.college,
  },
  {
    key: "departureDate",
    header: "Batch Date",
    width: 13,
    value: (r) => calendarDay(r.departureDate),
  },
  {
    key: "studentCount",
    header: "Total Students",
    width: 14,
    value: (r) => r.studentCount,
  },
  {
    key: "flyStatus",
    header: "Fly Status",
    width: 12,
    value: (r) => (r.flyStatus === "FLY" ? "Fly" : "Not Fly"),
  },
  {
    key: "managedBy",
    header: "Who Manage",
    width: 22,
    value: (r) => r.managedBy,
  },
];
const PEOPLE: ExportColumn<BatchStudentRow>[] = [
  {
    key: "leadId",
    header: "Lead ID",
    width: 12,
    value: (r) => shortLeadId(r.leadId),
  },
  {
    key: "counsellor",
    header: "Counsellor",
    width: 18,
    value: (r) => r.counsellor,
  },
  { key: "source", header: "Source", width: 16, value: (r) => r.source },
  { key: "branch", header: "Branch", width: 14, value: (r) => r.branch },
  {
    key: "registrationId",
    header: "Student ID",
    width: 15,
    value: (r) => r.registrationId,
  },
  {
    key: "fullName",
    header: "Student Name",
    width: 22,
    value: (r) => r.fullName,
  },
  {
    key: "fatherName",
    header: "Father Name",
    width: 20,
    value: (r) => r.fatherName,
  },
  { key: "phone", header: "Mobile No", width: 14, value: (r) => r.phone },
  { key: "country", header: "Country", width: 13, value: (r) => r.country },
  {
    key: "college",
    header: "University/College",
    width: 30,
    value: (r) => r.college,
  },
  {
    key: "batch",
    header: "Batch Name",
    width: 24,
    value: (r) =>
      r.batchName
        ? batchLabel({ batchNo: r.batchNo, name: r.batchName })
        : null,
  },
];
const APPLY_COLUMNS: ExportColumn<BatchStudentRow>[] = [
  ...PEOPLE,
  {
    key: "assignedAt",
    header: "Assigned Date",
    width: 14,
    value: (r) => momentDay(r.assignedAt),
  },
  {
    key: "status",
    header: "Status",
    width: 13,
    value: (r) => (r.batchId ? "Assigned" : "Not Assigned"),
  },
];
const TRAVEL_COLUMNS: ExportColumn<BatchStudentRow>[] = [
  ...PEOPLE,
  {
    key: "invitation",
    header: "Invitation",
    width: 24,
    value: (r) =>
      step(
        r.invitationReceived,
        "Received",
        r.entryDate ? `May enter from ${calendarDay(r.entryDate)}` : "",
      ),
  },
  {
    key: "visa",
    header: "Visa",
    width: 34,
    value: (r) =>
      step(
        r.visaReceived,
        "Received",
        r.visa ? r.visa.text.replaceAll(" · ", ", ") : "",
      ),
  },
  {
    key: "luggage",
    header: "Luggage",
    width: 14,
    value: (r) => (r.luggageAddedAt ? "Added" : "Not Added"),
  },
  {
    key: "ticket",
    header: "Flight Ticket",
    width: 26,
    value: (r) =>
      step(
        r.ticketCompleted,
        "Completed",
        r.flyDate ? `Fly date ${momentDay(r.flyDate)}` : "",
      ),
  },
];

type Cells = Array<Array<string | number>>;
interface Sheet {
  title: string;
  columns: Array<{ header: string; width: number }>;
  cells: Cells;
}

const toCsv = ({ columns, cells }: Sheet) =>
  // The marker at the start makes Excel read names in every script correctly.
  Buffer.from(
    `\uFEFF${[columns.map(({ header }) => header), ...cells].map((line) => line.map(csvCell).join(",")).join("\r\n")}\r\n`,
    "utf8",
  );

const toXlsx = ({ title, columns, cells }: Sheet) =>
  writeXlsxFile(
    [
      columns.map(({ header }) => ({
        value: header,
        fontWeight: "bold" as const,
        backgroundColor: "#EEF2FF",
      })),
      // Text cells are stored as text, so a value that starts with "=" is never run as a formula.
      ...cells.map((line) =>
        line.map((value) =>
          typeof value === "number"
            ? { value, type: Number }
            : { value, type: String },
        ),
      ),
    ],
    {
      sheet: title,
      columns: columns.map(({ width }) => ({ width })),
      stickyRowsCount: 1,
    },
  ).toBuffer();

const toPdf = ({ title, columns, cells }: Sheet) =>
  new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 24,
      info: { Title: title },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const padding = 3,
      left = doc.page.margins.left,
      bottom = doc.page.height - doc.page.margins.bottom;
    const available = doc.page.width - left - doc.page.margins.right;
    const all = columns.reduce((sum, { width }) => sum + width, 0);
    const widths = columns.map(({ width }) => (width / all) * available);
    const drawRow = (
      line: Array<string | number>,
      y: number,
      header: boolean,
    ) => {
      doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(6.5);
      const heights = line.map((value, i) =>
        doc.heightOfString(String(value), { width: widths[i]! - padding * 2 }),
      );
      const height = Math.max(...heights) + padding * 2;
      if (y + height > bottom) return null;
      let x = left;
      if (header) doc.rect(left, y, available, height).fill("#EEF2FF");
      line.forEach((value, i) => {
        doc
          .fillColor("#0F172A")
          .text(String(value), x + padding, y + padding, {
            width: widths[i]! - padding * 2,
          });
        x += widths[i]!;
      });
      doc
        .moveTo(left, y + height)
        .lineTo(left + available, y + height)
        .lineWidth(0.4)
        .strokeColor("#CBD5E1")
        .stroke();
      return y + height;
    };
    const headers = columns.map(({ header }) => header);
    const startPage = (y: number) => drawRow(headers, y, true) ?? y;

    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .fillColor("#0F172A")
      .text(title, left, doc.page.margins.top);
    let y = startPage(doc.page.margins.top + 22);
    for (const line of cells) {
      let next = drawRow(line, y, false);
      if (next === null) {
        doc.addPage();
        y = startPage(doc.page.margins.top);
        next = drawRow(line, y, false);
      }
      y = next ?? y;
    }
    if (!cells.length)
      doc
        .font("Helvetica")
        .fontSize(9)
        .text("No matching records.", left, y + 8);
    doc.end();
  });

const CONTENT_TYPES: Record<ExportFormat, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
};

export const buildExport = async (format: ExportFormat, sheet: Sheet) => ({
  contentType: CONTENT_TYPES[format],
  body: await {
    csv: async () => toCsv(sheet),
    xlsx: () => toXlsx(sheet),
    pdf: () => toPdf(sheet),
  }[format](),
});

const toSheet = <T>(
  title: string,
  columns: readonly ExportColumn<T>[],
  rows: readonly T[],
  wanted: readonly string[] | undefined,
): Sheet => {
  const shown = wanted?.length
    ? columns.filter(({ key }) => wanted.includes(key))
    : columns;
  if (!shown.length)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Show at least one column, then export again.",
    );
  return {
    title,
    columns: [
      { header: "#", width: 6 },
      ...shown.map(({ header, width }) => ({ header, width })),
    ],
    cells: rows.map((row, i) => [
      i + 1,
      ...shown.map(({ value }) => value(row) ?? ""),
    ]),
  };
};

export type ExportList = "batches" | StudentList;
const TITLES: Record<ExportList, string> = {
  batches: "Batches",
  apply: "Batch Apply",
  assigned: "Batch Assign List",
  final: "Batch Final List",
};

/** Exports everything that matches the filters, not only the page on the screen. */
export const exportList = async (
  organizationId: string,
  list: ExportList,
  filters: BatchFilters,
  format: ExportFormat,
  columns?: readonly string[],
) => {
  const slice = { limit: MAX_ROWS, offset: 0 };
  const assertSize = (total: number) => {
    if (total > MAX_ROWS)
      throw new ApiError(
        413,
        "EXPORT_TOO_LARGE",
        `This export has ${total} rows, and the limit is ${MAX_ROWS}. Use the filters to make it smaller.`,
      );
  };
  const build = async () => {
    if (list === "batches") {
      const { rows, total } = await listBatches(organizationId, filters, slice);
      assertSize(total);
      return toSheet(TITLES[list], BATCH_COLUMNS, rows, columns);
    }
    const { rows, total } = await listBatchStudents(
      organizationId,
      list,
      filters,
      slice,
    );
    assertSize(total);
    return toSheet(
      TITLES[list],
      list === "apply" ? APPLY_COLUMNS : TRAVEL_COLUMNS,
      rows,
      columns,
    );
  };
  return {
    ...(await buildExport(format, await build())),
    fileName: `${TITLES[list].toLowerCase().replaceAll(" ", "-")}.${format}`,
  };
};

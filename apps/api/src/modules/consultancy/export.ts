import { ApiError } from "../../lib/errors.js";
import { buildExport, type ExportFormat } from "../batches/export.js";
import type { ConsultancyUser } from "./access.js";
import { listCancelledStudents, type CancelledRow } from "./cancelled-list.js";
import type { StudentFilters } from "./filters.js";
import { listReceivables, type ReceivableRow } from "./receivable-list.js";
import {
  listConsultancyStudents,
  type ConsultancyPerson,
  type ConsultancyStudentRow,
  type Slice,
} from "./student-list.js";

/** Building a file holds every row in memory. The Batch exports have the same limit. */
const MAX_ROWS = 5000;
const dayIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone,
  });
const indiaDay = dayIn("Asia/Kolkata"),
  calendarDay = dayIn("UTC");

export interface ExportColumn<Row> {
  key: string;
  header: string;
  width: number;
  value: (row: Row) => string | number | null;
}

export const person = {
  registeredAt: {
    key: "registeredAt",
    header: "Reg. Date",
    width: 13,
    value: (r) => indiaDay.format(r.registeredAt).replaceAll("/", "-"),
  },
  // Leads have no short number, so the end of the internal ID is shown, as on the screen.
  leadId: {
    key: "leadId",
    header: "Lead ID",
    width: 12,
    value: (r) => r.leadId?.slice(-8).toUpperCase() ?? null,
  },
  source: {
    key: "source",
    header: "Lead Source",
    width: 16,
    value: (r) => r.source,
  },
  counsellor: {
    key: "counsellor",
    header: "Counsellor",
    width: 18,
    value: (r) => r.counsellor,
  },
  branch: {
    key: "branch",
    header: "Branch",
    width: 14,
    value: (r) => r.branch,
  },
  registrationId: {
    key: "registrationId",
    header: "Student ID",
    width: 15,
    value: (r) => r.registrationId,
  },
  fullName: {
    key: "fullName",
    header: "Student Name",
    width: 22,
    value: (r) => r.fullName,
  },
  fatherName: {
    key: "fatherName",
    header: "Father Name",
    width: 20,
    value: (r) => r.fatherName,
  },
  phone: {
    key: "phone",
    header: "Mobile No",
    width: 14,
    value: (r) => r.phone,
  },
  country: {
    key: "country",
    header: "Country",
    width: 13,
    value: (r) => r.country,
  },
} satisfies Record<string, ExportColumn<ConsultancyPerson>>;

const STUDENT_STATUS = {
  ADDED: "Fee Added",
  PENDING: "Fee Pending",
  CANCELLED: "Cancelled",
} as const;
const STUDENT_COLUMNS: ExportColumn<ConsultancyStudentRow>[] = [
  ...Object.values(person),
  {
    key: "college",
    header: "University/College",
    width: 30,
    value: (r) => r.college,
  },
  // Fees have at most ten digits, so a number holds them exactly.
  {
    key: "totalFee",
    header: "Total Fee",
    width: 13,
    value: (r) => (r.totalFee === null ? null : Number(r.totalFee)),
  },
  {
    key: "feeStatus",
    header: "Status",
    width: 13,
    value: (r) => STUDENT_STATUS[r.feeStatus],
  },
];

const RECEIVABLE_COLUMNS: ExportColumn<ReceivableRow>[] = [
  person.branch,
  person.counsellor,
  { ...person.source, header: "Source" },
  person.leadId,
  person.fullName,
  person.phone,
  {
    key: "firstPaymentOn",
    header: "First Payment Date",
    width: 13,
    value: (r) =>
      r.firstPaymentOn
        ? calendarDay.format(r.firstPaymentOn).replaceAll("/", "-")
        : null,
  },
  person.country,
  {
    key: "firstCollege",
    header: "1st College",
    width: 26,
    value: (r) => r.firstCollege,
  },
  {
    key: "secondCollege",
    header: "2nd College",
    width: 26,
    value: (r) => r.secondCollege,
  },
  {
    key: "totalFee",
    header: "Total Fees",
    width: 13,
    value: (r) => Number(r.totalFee),
  },
  { key: "paid", header: "Paid", width: 13, value: (r) => Number(r.paid) },
  {
    key: "concession",
    header: "Concession",
    width: 13,
    value: (r) => Number(r.concession),
  },
  { key: "dues", header: "Dues", width: 13, value: (r) => Number(r.dues) },
  {
    key: "feeStatus",
    header: "Status",
    width: 10,
    value: (r) => (r.feeStatus === "PAID" ? "Paid" : "Dues"),
  },
];

const CANCELLED_COLUMNS: ExportColumn<CancelledRow>[] = [
  {
    key: "cancelledAt",
    header: "Cancel Date",
    width: 13,
    value: (r) => indiaDay.format(r.cancelledAt).replaceAll("/", "-"),
  },
  person.registeredAt,
  person.registrationId,
  person.fullName,
  person.fatherName,
  person.phone,
  person.counsellor,
  person.branch,
  person.country,
  {
    key: "totalFee",
    header: "Total Fee",
    width: 13,
    value: (r) => (r.totalFee === null ? null : Number(r.totalFee)),
  },
  {
    key: "paid",
    header: "Amount Paid",
    width: 13,
    value: (r) => Number(r.paid),
  },
  {
    key: "concession",
    header: "Concession",
    width: 13,
    value: (r) => Number(r.concession),
  },
  {
    key: "dues",
    header: "Dues at Cancellation",
    width: 13,
    value: (r) => (r.dues === null ? null : Number(r.dues)),
  },
  {
    key: "cancelReason",
    header: "Reason",
    width: 34,
    value: (r) => r.cancelReason,
  },
  {
    key: "cancelledBy",
    header: "Cancelled By",
    width: 18,
    value: (r) => r.cancelledBy,
  },
];

/** Exports everything that matches the filters, not only the page on the screen. */
export const exportList = async <Row>(
  {
    title,
    name,
    columns,
    read,
  }: {
    title: string;
    name: string;
    columns: ExportColumn<Row>[];
    read: (slice: Slice) => Promise<{ rows: Row[]; total: number }>;
  },
  format: ExportFormat,
  /** What the user's own column menu shows. */
  wanted?: readonly string[],
  /** What the published layout hides for everybody. */
  hidden: readonly string[] = [],
) => {
  const shown = columns.filter(
    ({ key }) =>
      !hidden.includes(key) && (!wanted?.length || wanted.includes(key)),
  );
  if (!shown.length)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Show at least one column, then export again.",
    );
  const { rows, total } = await read({ limit: MAX_ROWS, offset: 0 });
  if (total > MAX_ROWS)
    throw new ApiError(
      413,
      "EXPORT_TOO_LARGE",
      `This export has ${total} rows, and the limit is ${MAX_ROWS}. Use the filters to make it smaller.`,
    );
  const file = await buildExport(format, {
    title,
    columns: [
      { header: "#", width: 6 },
      ...shown.map(({ header, width }) => ({ header, width })),
    ],
    cells: rows.map((row, i) => [
      i + 1,
      ...shown.map(({ value }) => value(row) ?? ""),
    ]),
  });
  return { ...file, fileName: `${name}.${format}` };
};

export const exportConsultancyStudents = (
  user: ConsultancyUser,
  filters: StudentFilters,
  format: ExportFormat,
  wanted?: readonly string[],
  hidden?: readonly string[],
) =>
  exportList(
    {
      title: "Student Consultancy List",
      name: "student-consultancy-list",
      columns: STUDENT_COLUMNS,
      read: (slice) => listConsultancyStudents(user, filters, slice),
    },
    format,
    wanted,
    hidden,
  );

export const exportReceivables = (
  user: ConsultancyUser,
  filters: StudentFilters,
  format: ExportFormat,
  wanted?: readonly string[],
  hidden?: readonly string[],
) =>
  exportList(
    {
      title: "Consultancy Fees Receivable",
      name: "consultancy-fees-receivable",
      columns: RECEIVABLE_COLUMNS,
      read: (slice) => listReceivables(user, filters, slice),
    },
    format,
    wanted,
    hidden,
  );

export const exportCancelledStudents = (
  user: ConsultancyUser,
  filters: StudentFilters,
  format: ExportFormat,
  wanted?: readonly string[],
  hidden?: readonly string[],
) =>
  exportList(
    {
      title: "Cancelled Students",
      name: "cancelled-students",
      columns: CANCELLED_COLUMNS,
      read: (slice) => listCancelledStudents(user, filters, slice),
    },
    format,
    wanted,
    hidden,
  );

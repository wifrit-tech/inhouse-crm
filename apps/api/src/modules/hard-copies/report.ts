import {
  HARD_COPY_DOCUMENTS,
  HARD_COPY_LABELS,
  hardCopyProgress,
  MANDATORY_HARD_COPIES,
  OPTIONAL_HARD_COPIES,
  type HardCopyDocument,
} from "@crm/shared";
import { tenantTransaction } from "../../lib/prisma.js";
import type { ExportFormat } from "../batches/export.js";
import {
  exportList,
  person,
  type ExportColumn,
} from "../consultancy/export.js";
import { STUDENT_FROM } from "../consultancy/student-list.js";
import type { HardCopyUser } from "./access.js";
import { hardCopyWhere, WITH_US, type HardCopyFilters } from "./filters.js";
import { listHardCopies, type HardCopyRow } from "./student-list.js";

/** Document-wise: how many of the students have handed in each paper. */
export const hardCopySummary = (user: HardCopyUser, filters: HardCopyFilters) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const where = hardCopyWhere(user, filters);
    const [count] = await tx.$queryRaw<
      Array<{ students: number }>
    >`SELECT count(*)::int AS "students" ${STUDENT_FROM} ${where}`;
    const rows = await tx.$queryRaw<
      Array<{ document: HardCopyDocument; received: number }>
    >`
      SELECT h."document", count(*)::int AS "received" ${STUDENT_FROM} JOIN "HardCopyReceipt" h ON ${WITH_US} ${where} GROUP BY h."document"`;
    const students = count?.students ?? 0,
      received = new Map(rows.map((row) => [row.document, row.received]));
    return {
      students,
      documents: HARD_COPY_DOCUMENTS.map((document) => {
        const found = received.get(document) ?? 0;
        return { document, received: found, notReceived: students - found };
      }),
    };
  });

const progressOf = (row: HardCopyRow) =>
  hardCopyProgress(
    HARD_COPY_DOCUMENTS.filter((document) => row.documents[document]),
  );
const shownDay = (day: string) => day.split("-").reverse().join("-");
const COLUMNS: ExportColumn<HardCopyRow>[] = [
  person.registrationId,
  person.fullName,
  person.fatherName,
  person.phone,
  { key: "college", header: "College", width: 26, value: (r) => r.college },
  person.branch,
  person.counsellor,
  { key: "rack", header: "Rack", width: 20, value: (r) => r.rack },
  {
    key: "mandatory",
    header: "Mandatory",
    width: 11,
    value: (r) =>
      `${progressOf(r).mandatory} of ${MANDATORY_HARD_COPIES.length}`,
  },
  {
    key: "optional",
    header: "Optional",
    width: 10,
    value: (r) => `${progressOf(r).optional} of ${OPTIONAL_HARD_COPIES.length}`,
  },
  ...HARD_COPY_DOCUMENTS.map(
    (document): ExportColumn<HardCopyRow> => ({
      key: document,
      header: HARD_COPY_LABELS[document],
      width: 18,
      value: (r) => {
        const receipt = r.documents[document];
        return receipt
          ? `${shownDay(receipt.receivedOn)}${receipt.by ? ` (${receipt.by})` : ""}`
          : "Not received";
      },
    }),
  ),
  {
    key: "lastReceivedOn",
    header: "Last Received",
    width: 13,
    value: (r) => r.lastReceivedOn && shownDay(r.lastReceivedOn),
  },
  {
    key: "registration",
    header: "Registration",
    width: 12,
    value: (r) => (r.cancelled ? "Cancelled" : "Active"),
  },
];

export const exportHardCopies = (
  user: HardCopyUser,
  filters: HardCopyFilters,
  format: ExportFormat,
  wanted?: readonly string[],
) =>
  exportList(
    {
      title: "Hard Copy Report",
      name: "hard-copy-report",
      columns: COLUMNS,
      read: (slice) => listHardCopies(user, filters, slice),
    },
    format,
    wanted,
  );

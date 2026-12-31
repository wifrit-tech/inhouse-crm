import { DOCUMENT_STATUS_LABELS, LEVEL_STATUS_LABELS, levelStatusOf, OVERALL_STATUS_LABELS, STUDENT_LEVEL_STATUS_LABELS, type DocumentStatus, type VerificationLevel } from "@crm/shared";
import type { ExportFormat } from "../batches/export.js";
import { exportList, person, type ExportColumn } from "../consultancy/export.js";
import type { DocumentStaff } from "./access.js";
import type { LevelFilters, StudentFilters } from "./filters.js";
import { listLevelStudents, type LevelStudentRow } from "./level-students.js";
import { typeReport, type TypeCounts } from "./reports.js";
import { documentTypes, listDocumentStudents, type DocumentStudentRow } from "./student-list.js";

const moment = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
const when = (value: Date) => moment.format(value).replaceAll("/", "-");

const LEVEL_COLUMNS: ExportColumn<LevelStudentRow>[] = [
  { key: "uploadedAt", header: "Uploaded", width: 16, value: (r) => when(r.uploadedAt) },
  { key: "registrationId", header: "Student ID", width: 15, value: (r) => r.registrationId },
  { key: "fullName", header: "Student Name", width: 22, value: (r) => r.fullName },
  { key: "course", header: "Course", width: 14, value: (r) => r.course },
  { key: "batch", header: "Batch", width: 16, value: (r) => r.batch },
  { key: "branch", header: "Branch", width: 14, value: (r) => r.branch },
  { key: "counsellor", header: "Counsellor", width: 18, value: (r) => r.counsellor },
  { key: "documents", header: "Documents", width: 18, value: (r) => `${r.reviewed} of ${r.total} reviewed` },
  {
    key: "status",
    header: "Status",
    width: 22,
    value: (r) => `${STUDENT_LEVEL_STATUS_LABELS[r.status]}${r.status === "AWAITING_V1" ? ` (${r.approved} approved in Verification 2)` : ""}`,
  },
];
export const exportLevel = (user: DocumentStaff, level: VerificationLevel, filters: LevelFilters, format: ExportFormat, wanted?: readonly string[]) =>
  exportList(
    {
      title: `Document Verification ${level}`,
      name: `document-verification-${level}`,
      columns: LEVEL_COLUMNS,
      read: (slice) => listLevelStudents(user, level, filters, slice),
    },
    format,
    wanted,
  );

/** For example "V1 Approved / V2 Pending". */
const bothLevels = (status: DocumentStatus) => {
  if (status === "NOT_UPLOADED") return DOCUMENT_STATUS_LABELS[status];
  const second = levelStatusOf(2, status);
  return `V1 ${LEVEL_STATUS_LABELS[levelStatusOf(1, status)!]} / V2 ${second ? LEVEL_STATUS_LABELS[second] : "-"}`;
};
export const exportDocumentStudents = async (user: DocumentStaff, filters: StudentFilters, format: ExportFormat, wanted?: readonly string[]) => {
  const types = await documentTypes(user);
  const columns: ExportColumn<DocumentStudentRow>[] = [
    person.registeredAt,
    person.registrationId,
    person.fullName,
    person.phone,
    { key: "course", header: "Course", width: 13, value: (r) => r.course },
    { key: "batch", header: "Batch", width: 14, value: (r) => r.batch },
    person.branch,
    person.counsellor,
    ...types.map(({ id, label }): ExportColumn<DocumentStudentRow> => ({ key: id, header: label, width: 14, value: (r) => bothLevels(r.documents[id]!) })),
    { key: "overall", header: "Overall Status", width: 18, value: (r) => OVERALL_STATUS_LABELS[r.overall] },
  ];
  return exportList(
    { title: "Student-wise Document Report", name: "documents-student-wise", columns, read: (slice) => listDocumentStudents(user, filters, slice) },
    format,
    wanted,
  );
};

const count = (key: DocumentStatus): ExportColumn<TypeCounts> => ({ key, header: DOCUMENT_STATUS_LABELS[key], width: 13, value: (r) => r.counts[key] });
const TYPE_COLUMNS: ExportColumn<TypeCounts>[] = [
  { key: "name", header: "Document", width: 28, value: (r) => r.name },
  { key: "required", header: "Required", width: 10, value: (r) => (r.required ? "Yes" : "No") },
  ...(["NOT_UPLOADED", "PENDING_V1", "PENDING_V2", "REJECTED_V1", "REJECTED_V2", "VERIFIED"] as const).map(count),
];
export const exportTypes = (user: DocumentStaff, filters: StudentFilters, format: ExportFormat, wanted?: readonly string[]) =>
  exportList(
    {
      title: "Document-wise Report",
      name: "documents-document-wise",
      columns: TYPE_COLUMNS,
      read: async () => {
        const { documents } = await typeReport(user, filters);
        return { rows: documents, total: documents.length };
      },
    },
    format,
    wanted,
  );

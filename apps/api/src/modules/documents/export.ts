import { DOCUMENT_STEPS } from "@crm/shared";
import type { ExportFormat } from "../batches/export.js";
import { exportList, person, type ExportColumn } from "../consultancy/export.js";
import type { DocumentUser } from "./access.js";
import type { DocumentFilters } from "./filters.js";
import { listDocumentStudents, type DocumentStudentRow } from "./student-list.js";

const STATUS = { COMPLETED: "Completed", PARTIAL: "Partial", NOT_UPLOADED: "Not Uploaded" } as const;
/** The same columns, in the same order, as on the screen. */
const COLUMNS: ExportColumn<DocumentStudentRow>[] = [
  { ...person.registeredAt, header: "Date" },
  person.counsellor,
  { ...person.source, header: "Source" },
  person.branch,
  person.registrationId,
  person.fullName,
  person.fatherName,
  person.phone,
  person.country,
  { key: "college", header: "College", width: 30, value: (r) => r.college },
  { key: "uploaded", header: "File Upload Status", width: 13, value: ({ progress }) => `${progress.uploaded}/${progress.required} Files` },
  { key: "verified", header: "Verified", width: 18, value: ({ progress, status }) => `${STATUS[status]} (${progress.verified}/${progress.required})` },
];

export const exportDocumentStudents = (user: DocumentUser, filters: DocumentFilters, format: ExportFormat, wanted?: readonly string[]) => {
  const step = DOCUMENT_STEPS.find(({ id }) => id === filters.step);
  return exportList(
    {
      title: step ? `Verifying Documents (${step.label})` : "All Student List (Documents)",
      name: step ? `documents-${step.id}` : "documents-all-students",
      columns: COLUMNS,
      read: (slice) => listDocumentStudents(user, filters, slice),
    },
    format,
    wanted,
  );
};

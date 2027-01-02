import { LEVEL_TABS } from "@crm/shared";
import { documentHandoverPaths } from "./swagger-document-handovers.js";
import { hardCopyPaths } from "./swagger-hard-copies.js";

/** API documentation of the Documents module, and of Hard Copy. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const path = (name: string, description: string) => ({ name, in: "path", required: true, description, schema: { type: "string" } });
const reply = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
});
const studentId = path("studentId", "Student ID."), documentId = path("documentId", "Document ID.");
const SHARED = [query("search", "Lead ID, student ID, student or father's name, or mobile."),
  query("branchIds", "Comma-separated branch IDs from the reference data."),
  query("courses", "Course names as a JSON list, such as [\"MBBS\"]."),
  query("batchIds", "Comma-separated batch IDs."),
  query("typeIds", "Comma-separated document type IDs."),
  query("from", "First day in India: of the upload in Verification 1 and 2, of the registration in the other lists.", { type: "string", format: "date" }),
  query("to", "Last day.", { type: "string", format: "date" }),
  query("sort", "Column key."),
  query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
];
const levelFilters = (level: 1 | 2) => [
  ...SHARED,
  query(
    "status",
    `PENDING and REJECTED: at least one such document. APPROVED: all documents${level === 2 ? ", and every required one passed Verification 1. AWAITING_V1: all approved, but a required document has not passed Verification 1" : ""}. With typeIds, the same document must match both.`,
    { type: "string", enum: LEVEL_TABS[level] },
  ),
];
const STUDENT_FILTERS = [
  ...SHARED,
  query("overall", "Overall status.", { type: "string", enum: ["DONE", "SECOND_NOT_DONE", "FIRST_NOT_DONE"] }),
  query("documentStatus", "Students with a required document, or one of typeIds, in this state.", {
    type: "string", enum: ["NOT_UPLOADED", "PENDING_V1", "REJECTED_V1", "PENDING_V2", "REJECTED_V2", "VERIFIED", "PENDING", "REJECTED"],
  }),
];
const PAGE = [
  query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
  query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
];
const EXPORT = [
  { ...query("format", "File type.", { type: "string", enum: ["xlsx", "csv", "pdf"] }), required: true },
  query("columns", "Comma-separated column keys. All columns when left out."),
];
const FILE = { description: "The file.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } };
const NOT_FOUND = { "404": { description: "Not found, cancelled, or outside this person's students." } };

const READ = "documents:read", EXPORT_TOO = "documents:read and documents:export", ANY = "documents:read, documents:verify-1 or documents:verify-2";
const operation = (summary: string, needs: string, extra: Json = {}, responses: Json = {}) => ({
  summary,
  description: `INTERNAL workspaces only. Needs ${needs}. HIV Reports are left out without documents:view-hiv. Counsellors reach only their own students, and other staff those of their branches.`,
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    "200": reply("Done."),
    "400": { description: "The filters or fields are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The permission is missing, or the workspace is not INTERNAL." },
    ...responses,
  },
});
const base = "/api/organization/documents";

const TOO_LARGE = { "200": FILE, "413": { description: "More than 5000 rows match." } };
const levelPaths = ([1, 2] as const).map((number): Record<string, Record<string, unknown>> => ({
  [`${base}/verification/${number}`]: { get: operation(`Students of Verification ${number}, one row each, and the number of students for each status`, `documents:verify-${number}`, { parameters: [...levelFilters(number), ...PAGE] }) },
  [`${base}/verification/${number}/students/{studentId}`]: { get: operation(`One student's documents in Verification ${number}`, `documents:verify-${number}`, { parameters: [studentId] }, NOT_FOUND) },
  [`${base}/verification/${number}/{documentId}`]: {
    patch: operation(
      `Approve or reject a document in Verification ${number}`,
      `documents:verify-${number}`,
      {
        parameters: [documentId],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["decision"],
                properties: {
                  decision: { type: "string", enum: ["APPROVED", "REJECTED"] },
                  remarks: { type: "string", maxLength: 1000, description: "Required for a rejection. The student sees the reason of a rejection." },
                },
              },
              example: { decision: "REJECTED", remarks: "The photo is not clear." },
            },
          },
        },
      },
      { ...NOT_FOUND, "409": { description: "The document is not waiting for this level, or a newer file was uploaded." } },
    ),
  },
  [`${base}/reports/verification/${number}`]: { get: operation(`Report of Verification ${number}, one row for each student`, READ, { parameters: [...levelFilters(number), ...PAGE] }) },
  [`${base}/export/verification-${number}`]: { get: operation(`Export the report of Verification ${number}`, EXPORT_TOO, { parameters: [...EXPORT, ...levelFilters(number)] }, TOO_LARGE) },
}));

export const documentPaths: Record<string, Record<string, unknown>> = {
  ...hardCopyPaths,
  ...documentHandoverPaths,
  [`${base}/reference-data`]: { get: operation("Branches, courses, batches and document types for the filters", ANY) },
  ...Object.assign({}, ...levelPaths),
  [`${base}/students`]: { get: operation("Student-wise report", READ, { parameters: [...STUDENT_FILTERS, ...PAGE] }) },
  [`${base}/export/students`]: { get: operation("Export the student-wise report", EXPORT_TOO, { parameters: [...EXPORT, ...STUDENT_FILTERS] }, TOO_LARGE) },
  [`${base}/reports/documents`]: { get: operation("Document-wise report. typeIds chooses the rows, not the students", READ, { parameters: STUDENT_FILTERS }) },
  [`${base}/export/documents`]: { get: operation("Export the document-wise report", EXPORT_TOO, { parameters: [...EXPORT, ...STUDENT_FILTERS] }, TOO_LARGE) },
  [`${base}/students/{studentId}`]: { get: operation("One student's details, documents and history", ANY, { parameters: [studentId] }, NOT_FOUND) },
  [`${base}/students/{studentId}/files/{documentId}`]: {
    get: operation(
      "View or download a private file",
      ANY,
      { parameters: [studentId, documentId, query("download", "Send 1 to download.", { type: "string", enum: ["1"] })] },
      { "200": FILE, ...NOT_FOUND, "415": { description: "DOC and DOCX files can only be downloaded." } },
    ),
  },
};

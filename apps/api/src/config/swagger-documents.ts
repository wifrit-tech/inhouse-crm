/** API documentation of the Documents module. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const path = (name: string, description: string) => ({ name, in: "path", required: true, description, schema: { type: "string" } });
const reply = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
});
const studentId = path("studentId", "Student ID."), documentId = path("documentId", "Document ID.");
const BRANCHES = query("branchIds", "Comma-separated branch IDs from the reference data.");
const FILTERS = [
  query("step", "Verification step. All students when left out.", { type: "string", enum: ["step-1", "step-2"] }),
  query("search", "Lead ID, student ID, student or father's name, or mobile."),
  BRANCHES,
  query("status", "Verification progress.", { type: "string", enum: ["COMPLETED", "PARTIAL", "NOT_UPLOADED"] }),
  query("sort", "Column key."),
  query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
];
const FILE = { description: "The file.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } };
const NOT_FOUND = { "404": { description: "Not found, cancelled, or outside this person's students." } };

const operation = (summary: string, action = "", extra: Json = {}, responses: Json = {}) => ({
  summary,
  description: `INTERNAL workspaces only. Needs documents:read${action ? ` and ${action}` : ""}. Counsellors reach only their own students, and other staff those of their branches.`,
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

export const documentPaths: Record<string, Record<string, unknown>> = {
  [`${base}/reference-data`]: { get: operation("Branches for the filter") },
  [`${base}/students`]: {
    get: operation("Students with their upload and verification progress", "", {
      parameters: [
        ...FILTERS,
        query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
        query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
      ],
    }),
  },
  [`${base}/export/students`]: {
    get: operation(
      "Export the student list",
      "documents:export",
      {
        parameters: [
          { ...query("format", "File type.", { type: "string", enum: ["xlsx", "csv", "pdf"] }), required: true },
          query("columns", "Comma-separated column keys. All columns when left out."),
          ...FILTERS,
        ],
      },
      { "200": FILE, "413": { description: "More than 5000 rows match." } },
    ),
  },
  [`${base}/reports/steps`]: {
    get: operation("Completed, partial and not uploaded students of each step", "", {
      parameters: [BRANCHES, query("groupBy", "One row for each of these.", { type: "string", enum: ["branch", "counsellor"], default: "branch" })],
    }),
  },
  [`${base}/reports/documents`]: { get: operation("Uploaded, verified, rejected and missing files of each document type", "", { parameters: [BRANCHES] }) },
  [`${base}/students/{studentId}`]: { get: operation("One student's details and documents", "", { parameters: [studentId] }, NOT_FOUND) },
  [`${base}/students/{studentId}/files/{documentId}`]: {
    get: operation(
      "View or download a private file",
      "",
      { parameters: [studentId, documentId, query("download", "Send 1 to download.", { type: "string", enum: ["1"] })] },
      { "200": FILE, ...NOT_FOUND, "415": { description: "DOC and DOCX files can only be downloaded." } },
    ),
  },
  [`${base}/students/{studentId}/files/{documentId}/review`]: {
    patch: operation(
      "Verify or reject a document",
      "documents:manage",
      {
        parameters: [studentId, documentId],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["decision"],
                properties: {
                  decision: { type: "string", enum: ["VERIFIED", "REJECTED"] },
                  remarks: { type: "string", maxLength: 1000, description: "Required for a rejection. The student sees the reason of a rejection." },
                },
              },
              example: { decision: "REJECTED", remarks: "The photo is not clear." },
            },
          },
        },
      },
      { ...NOT_FOUND, "409": { description: "A newer file was uploaded, or the document statuses are not set up." } },
    ),
  },
};

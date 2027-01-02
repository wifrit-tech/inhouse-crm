import { HARD_COPY_DOCUMENTS, HARD_COPY_STATUSES, MANDATORY_HARD_COPIES } from "@crm/shared";

/** API documentation of the Hard Copy page. It is published together with the Documents module. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const day = { type: "string", format: "date" };
const FILTERS = [
  query("search", "Lead ID, student ID, student or father's name, or mobile."),
  query("status", `RECEIVED: all mandatory documents are with us (${MANDATORY_HARD_COPIES.join(", ")}). NOT_RECEIVED: one of them is missing. CANCELLED: cancelled registrations whose documents are still with us. All active students when left out.`, { type: "string", enum: HARD_COPY_STATUSES }),
  query("branchIds", "Comma-separated branch IDs from the reference data."),
  query("collegeIds", "Comma-separated IDs of colleges the student selected."),
  query("rackIds", "Comma-separated college IDs of the racks the documents lie in."),
  query("documents", `Comma-separated: ${HARD_COPY_DOCUMENTS.join(", ")}. With status NOT_RECEIVED one of them is missing, otherwise one of them was received.`),
  query("from", "First day a document was received.", day),
  query("to", "Last day.", day),
  query("sort", "Column key."),
  query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
];
const PAGE = [
  query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
  query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
];
const studentId = { name: "studentId", in: "path", required: true, description: "Student ID.", schema: { type: "string" } };
const body = (required: string[], properties: Json, example: Json) => ({
  requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required, properties }, example } } },
});
const operation = (summary: string, needs: string, extra: Json = {}, responses: Json = {}) => ({
  summary,
  description: `INTERNAL workspaces only. Needs leads:read and ${needs}. Shows only students whose leads this person sees in the CRM.`,
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    "200": {
      description: "Done.",
      content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
    },
    "400": { description: "The filters or fields are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "A permission is missing, or the workspace is not INTERNAL." },
    ...responses,
  },
});
const NOT_FOUND = { "404": { description: "Not found, or outside this person's students." } };
const READ = "hard-copies:read", MANAGE = "hard-copies:read and hard-copies:manage";
const base = "/api/organization/hard-copies";

export const hardCopyPaths: Record<string, Record<string, unknown>> = {
  [base]: { get: operation("Registered students with their paper documents", READ, { parameters: [...FILTERS, ...PAGE] }) },
  [`${base}/stats`]: { get: operation("The numbers of the cards: total, received, notReceived, handedOver and cancelled. Each is the total of its list", READ) },
  [`${base}/summary`]: { get: operation("How many students handed in each document", READ, { parameters: FILTERS }) },
  [`${base}/reference-data`]: { get: operation("Branches, colleges and racks for the filters", READ) },
  [`${base}/export`]: {
    get: operation(
      "Export the report",
      "hard-copies:read and hard-copies:export",
      {
        parameters: [
          { ...query("format", "File type.", { type: "string", enum: ["xlsx", "csv", "pdf"] }), required: true },
          query("columns", "Comma-separated column keys. All columns when left out."),
          ...FILTERS,
        ],
      },
      { "200": { description: "The file.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } }, "413": { description: "More than 5000 rows match." } },
    ),
  },
  [`${base}/students/{studentId}`]: { get: operation("One student's documents, racks and history", READ, { parameters: [studentId] }, NOT_FOUND) },
  [`${base}/students/{studentId}/receive`]: {
    post: operation(
      "Mark documents as received, or move them to another rack",
      MANAGE,
      {
        parameters: [studentId],
        ...body(
          ["rackCollegeId", "documents"],
          {
            receivedOn: { ...day, description: "Needed with documents. Not in the future, by the day in India." },
            rackCollegeId: { type: "string", nullable: true, description: "A college the student selected. Null only when there is none." },
            documents: { type: "array", items: { type: "string", enum: HARD_COPY_DOCUMENTS }, description: "Empty to change the rack only." },
          },
          { receivedOn: "2027-01-02", rackCollegeId: "college-id", documents: ["PASSPORT", "AADHAAR"] },
        ),
      },
      { ...NOT_FOUND, "409": { description: "The registration is not complete or is cancelled, a soft copy is not verified, or a document is already received. Nothing is saved." } },
    ),
  },
  [`${base}/students/{studentId}/remove`]: {
    post: operation(
      "Take away the mark of one document that was marked by mistake. Returning a document is done in Document Handover",
      MANAGE,
      {
        parameters: [studentId],
        ...body(
          ["document", "reason"],
          {
            document: { type: "string", enum: HARD_COPY_DOCUMENTS },
            reason: { type: "string", minLength: 1, maxLength: 500 },
          },
          { document: "PASSPORT", reason: "Marked for the wrong student" },
        ),
      },
      { ...NOT_FOUND, "409": { description: "The document is not marked as received any more." } },
    ),
  },
};

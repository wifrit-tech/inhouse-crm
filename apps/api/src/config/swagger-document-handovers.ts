import { HANDOVER_RELATIONS, HANDOVER_STATUSES } from "@crm/shared";

/** API documentation of Document Handover. It is published together with the Documents module. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const path = (name: string, description: string) => ({ name, in: "path", required: true, description, schema: { type: "string" } });
const LIST = [
  query("search", "Student ID, student or father's name, or mobile. In the history also the receipt number."),
  query("branchIds", "Comma-separated branch IDs from the reference data."),
  query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
  query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
];
const day = { type: "string", format: "date" }, image = { type: "string", format: "binary" };
const READ = "document-handovers:read", MANAGE = "document-handovers:read and document-handovers:manage";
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
    "400": { description: "The filters or fields are not valid, or a signature is missing." },
    "401": { description: "The session has ended." },
    "403": { description: "A permission is missing, or the workspace is not INTERNAL." },
    ...responses,
  },
});
const NOT_FOUND = { "404": { description: "Not found, or outside this person's students." } };
const base = "/api/organization/document-handovers";

export const documentHandoverPaths: Record<string, Record<string, unknown>> = {
  [base]: {
    get: operation("Students whose paper documents are in the office", READ, {
      parameters: [
        ...LIST,
        query("status", "READY: all mandatory documents are with us, or the registration is cancelled. INCOMPLETE: some documents are, but not all mandatory ones.", { type: "string", enum: HANDOVER_STATUSES, default: "READY" }),
        query("rackIds", "Comma-separated college IDs of the racks."), query("sort", "Column key."), query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
      ],
    }),
  },
  [`${base}/stats`]: { get: operation("The numbers of the cards: students to give to, and handovers today, this month and in total, by the day in India", READ) },
  [`${base}/history`]: {
    get: operation("Handovers, newest first", READ, { parameters: [...LIST, query("from", "First day, in India.", day), query("to", "Last day.", day)] }),
  },
  [`${base}/reference-data`]: { get: operation("Branches and racks for the filters", READ) },
  [`${base}/students/{studentId}`]: {
    get: operation("One student and the documents that are in the office", READ, { parameters: [path("studentId", "Student ID.")] }, NOT_FOUND),
    post: operation(
      "Give documents back to the student",
      MANAGE,
      {
        parameters: [path("studentId", "Student ID.")],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                required: ["requestId", "receiptIds", "parentName", "parentRelation", "studentSignature", "parentSignature"],
                properties: {
                  requestId: { type: "string", format: "uuid", description: "New for each form. Sending it again returns the first handover." },
                  receiptIds: { type: "string", description: "Comma-separated. The documents that are given back. The mandatory ones in the office must be among them. Optional ones may be left out, and the handover is complete all the same." },
                  parentName: { type: "string", maxLength: 100, description: "English letters." },
                  parentRelation: { type: "string", enum: HANDOVER_RELATIONS },
                  studentSignature: { ...image, description: "PNG, up to 200 KB." },
                  parentSignature: { ...image, description: "PNG, up to 200 KB." },
                },
              },
            },
          },
        },
      },
      {
        ...NOT_FOUND,
        "409": { description: "The documents changed, a mandatory one in the office is left out, or the handover is already complete. Nothing is saved." },
        "413": { description: "A signature is larger than 200 KB." },
        "415": { description: "A signature is not a readable PNG." },
      },
    ),
  },
  [`${base}/{handoverId}/receipt`]: {
    get: operation(
      "The signed receipt as a PDF",
      READ,
      { parameters: [path("handoverId", "Handover ID.")] },
      {
        "200": { description: "The file.", content: { "application/pdf": { schema: image } } },
        ...NOT_FOUND,
        "409": { description: "A stored signature does not match its saved hash." },
        "502": { description: "The signatures could not be loaded." },
      },
    ),
  },
};

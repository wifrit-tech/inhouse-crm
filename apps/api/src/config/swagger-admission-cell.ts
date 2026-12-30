/** API documentation of the Admission Cell. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const operation = (summary: string, extra: Json = {}) => ({
  summary,
  description:
    "INTERNAL workspaces only. Needs admission-cell:read. The Organization Admin sees every student, counsellors their own, Admission staff the applications they can open, and other staff the students of their branches.",
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    "200": {
      description: "Done.",
      content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
    },
    "400": { description: "The filters are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The permission is missing, or the workspace is not INTERNAL." },
  },
});
const base = "/api/organization/admission-cell";

export const admissionCellPaths: Record<string, Record<string, unknown>> = {
  [`${base}/applications`]: {
    get: operation("First or second college applications of students whose registration fee is complete", {
      parameters: [
        { ...query("choice", "1 for 1st College Apply, 2 for 2nd College Apply.", { type: "string", enum: ["1", "2"] }), required: true },
        query("search", "Lead ID, student ID, student or father's name, or mobile."),
        query("collegeIds", "Comma-separated college IDs. Only the application of this list is compared."),
        query("countries", "Comma-separated countries of the college."),
        query("branchIds", "Comma-separated branch IDs from the reference data."),
        query("counsellorIds", "Comma-separated counsellor IDs from the reference data."),
        query("status", "Application status. An application without a status counts as CREATED.", {
          type: "string",
          enum: ["CREATED", "DOCUMENTS_PENDING", "READY_FOR_SUBMISSION", "APPLIED", "UNDER_COLLEGE_REVIEW", "ADMISSION_LETTER_RECEIVED", "REJECTED", "ON_HOLD"],
        }),
        query("sort", "Column key. The newest application first when left out."),
        query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
        query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
        query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
      ],
    }),
  },
  [`${base}/reference-data`]: { get: operation("Colleges, branches and counsellors for the filters") },
};

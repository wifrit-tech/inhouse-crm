/** API documentation of the Invitation module. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const path = (name: string) => ({ name, in: "path", required: true, schema: { type: "string" } });
const operation = (summary: string, extra: Json = {}, responses: Json = {}) => ({
  summary,
  description: "INTERNAL workspaces and the Organization Admin only.",
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    "200": { description: "Done." },
    "400": { description: "The filters or fields are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The user is not an Organization Admin, or the workspace is not INTERNAL." },
    ...responses,
  },
});
const body = (properties: Json, required: string[]) => ({
  requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required, properties } } } },
});
const status = { type: "string", enum: ["PENDING", "REQUESTED", "RECEIVED"] };
const day = { type: "string", format: "date" };
const dates = { entryDate: day, expiryDate: { ...day, description: "Must be after entryDate." } };
const application = path("applicationId");
const FAILS = { "404": { description: "The student is not on this organization's invitation list." }, "409": { description: "A student has changed since the list was loaded. Nothing is saved." } };
const base = "/api/organization/invitations";

export const invitationPaths: Record<string, Record<string, unknown>> = {
  [base]: {
    get: operation("List students for the invitation", {
      parameters: [
        query("search", "Student ID, name or mobile."),
        query("status", "Invitation status.", status),
        query("collegeId", "College ID."),
        query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
        query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
      ],
    }),
  },
  [`${base}/summary`]: { get: operation("Overview totals, colleges, students waiting longest and recent activity") },
  [`${base}/status`]: {
    post: operation("Change the status of up to 100 students. Leaving RECEIVED removes the letter", body(
      { applicationIds: { type: "array", minItems: 1, maxItems: 100, items: { type: "string" } }, from: status, to: status, dates: { type: "object", description: "Required when `to` is RECEIVED, and only then.", required: ["entryDate", "expiryDate"], properties: dates } }, ["applicationIds", "from", "to"],
    ), FAILS),
  },
  [`${base}/{applicationId}/dates`]: { put: operation("Correct the dates of a received invitation", { parameters: [application], ...body(dates, ["entryDate", "expiryDate"]) }, FAILS) },
  [`${base}/{applicationId}/file`]: {
    post: operation("Upload the invitation letter and mark it Received", {
      parameters: [application],
      requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["file", "entryDate", "expiryDate"], properties: { ...dates, file: { type: "string", format: "binary" } } } } } },
    }, { "201": { description: "Saved." }, "413": { description: "The file is larger than 10 MB." }, "415": { description: "The file type is not allowed." }, ...FAILS }),
  },
};

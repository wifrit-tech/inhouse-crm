/** API documentation of the Document Translation module. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const reply = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
});
const operation = (summary: string, extra: Json = {}, responses: Json = {}) => ({
  summary,
  description: "INTERNAL workspaces and the Organization Admin only.",
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    "200": reply("Done."),
    "400": { description: "The filters or fields are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The user is not an Organization Admin, or the workspace is not INTERNAL." },
    ...responses,
  },
});
const body = (properties: Json, required: string[], example: Json) => ({
  requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required, properties }, example } } },
});

const FILTERS = [
  query("search", "Lead ID, student ID, name or mobile."),
  ...["dateFrom", "dateTo"].map((name) => query(name, "Inclusive date of the current status. For pending students, the registration date.", { type: "string", format: "date" })),
  query("sourceTypes", "Where the student came from.", { type: "string", enum: ["CRM", "AGENT"] }),
  ...["counsellorIds", "branchIds", "countries", "collegeIds", "translatorIds"].map((name) => query(name, "Comma-separated values.")),
  query("collegeType", "SELF: direct admissions. OTHER: through a mediator.", { type: "string", enum: ["SELF", "OTHER", "NOT_SET"] }),
  query("statuses", "Comma-separated: PENDING, APPLIED, RECEIVED."),
  query("sort", "Column key."),
  query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
];
const ids = { type: "array", minItems: 1, maxItems: 100, items: { type: "string" } };
const applicationId = { name: "applicationId", in: "path", required: true, description: "College application ID.", schema: { type: "string" } };
const CHANGED = { "409": { description: "A student has changed since the list was loaded. Nothing is saved." } };
const NOT_FOUND = { "404": { description: "The student is not on this organization's translation list." } };
const base = "/api/organization/translations";

export const translationPaths: Record<string, Record<string, unknown>> = {
  [base]: {
    get: operation("List students for translation", {
      parameters: [
        ...FILTERS,
        query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
        query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
      ],
    }),
  },
  [`${base}/summary`]: { get: operation("Overview totals, colleges, translators and recent activity") },
  [`${base}/reference-data`]: { get: operation("Names for the filters") },
  [`${base}/export`]: {
    get: operation("Export the list", {
      parameters: [
        { ...query("format", "File type.", { type: "string", enum: ["xlsx", "csv", "pdf"] }), required: true },
        query("columns", "Comma-separated column keys. All columns when left out."),
        ...FILTERS,
      ],
    }, { "200": { description: "The file, with every row that matches the filters." }, "413": { description: "More than 5000 rows match." } }),
  },
  [`${base}/apply`]: {
    post: operation("Send students to a translator", body(
      { applicationIds: ids, translatorId: { type: "string" }, remarks: { type: "string", nullable: true, maxLength: 500 } },
      ["applicationIds", "translatorId"],
      { applicationIds: ["application-id"], translatorId: "translator-id" },
    ), CHANGED),
  },
  [`${base}/receive`]: {
    post: operation("Mark translations as received", body({ applicationIds: ids }, ["applicationIds"], { applicationIds: ["application-id"] }), CHANGED),
  },
  [`${base}/{applicationId}`]: { get: operation("One student's documents and translation history", { parameters: [applicationId] }, NOT_FOUND) },
  [`${base}/{applicationId}/undo`]: {
    post: operation("Undo the last step", {
      parameters: [applicationId],
      ...body({ from: { type: "string", enum: ["APPLIED", "RECEIVED"] } }, ["from"], { from: "APPLIED" }),
    }, { ...NOT_FOUND, ...CHANGED }),
  },
};

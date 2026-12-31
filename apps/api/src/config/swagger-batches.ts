/** API documentation of the Batch module. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const tenant = [{ cookieAuth: [] }];
const body = (schema: Json, example: unknown) => ({ required: true, content: { "application/json": { schema, example } } });
const reply = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
});
const ERRORS = {
  "400": { description: "The filters or fields are not valid." },
  "401": { description: "The session has ended." },
  "403": { description: "The employee does not hold the needed batch permission, or the workspace is not INTERNAL." },
};
const path = (name: string, description: string) => ({ name, in: "path", required: true, description, schema: { type: "string" } });
const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });

const FILTERS = [
  query("search", "Lead ID, student ID, name or mobile. On the batch list: Batch No, name or college."),
  ...["batchIds", "collegeIds", "countries", "branchIds", "counsellorIds", "managerIds"].map((name) => query(name, "Comma-separated values.")),
  query("sourceTypes", "Where the student came from.", { type: "string", enum: ["CRM", "AGENT"] }),
  ...["batchDateFrom", "batchDateTo", "flyDateFrom", "flyDateTo", "assignedFrom", "assignedTo"].map((name) => query(name, "Inclusive date.", { type: "string", format: "date" })),
  query("flyStatus", "Fly status of the batch.", { type: "string", enum: ["FLY", "NOT_FLY"] }),
  query("assignment", "Whether the student is in a batch.", { type: "string", enum: ["ASSIGNED", "UNASSIGNED"] }),
  query("invitation", "Invitation status.", { type: "string", enum: ["PENDING", "RECEIVED"] }),
  query("visa", "Visa status.", { type: "string", enum: ["PENDING", "RECEIVED"] }),
  query("ticket", "Flight ticket status. Completed means BOOKED.", { type: "string", enum: ["PENDING", "COMPLETED"] }),
  query("withStudents", "Batch list only: batches with students on that list.", { type: "string", enum: ["ASSIGNED", "FINAL"] }),
  query("sort", "Column key."),
  query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
];
const PAGE = [
  query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
  query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
];

const operation = (summary: string, permission: string, extra: Json = {}, responses: Json = {}) => ({
  summary,
  description: `INTERNAL workspaces only. Needs batches:read${permission ? ` and ${permission}` : ""} for the whole organization.`,
  security: tenant,
  ...extra,
  responses: { "200": reply("Done."), ...ERRORS, ...responses },
});
const list = (summary: string, permission = "") => ({ get: operation(summary, permission, { parameters: [...FILTERS, ...PAGE] }) });
const download = (summary: string, permission: string) => ({
  get: operation(summary, permission, {
    parameters: [
      { ...query("format", "File type.", { type: "string", enum: ["xlsx", "csv", "pdf"] }), required: true },
      query("columns", "Comma-separated column keys. All columns when left out."),
      ...FILTERS,
    ],
  }, { "200": { description: "The file, with every row that matches the filters." }, "413": { description: "More than 5000 rows match." } }),
});

const batchBody = body(
  {
    type: "object",
    additionalProperties: false,
    required: ["batchNo", "name", "collegeId", "departureDate"],
    properties: {
      batchNo: { type: "string", maxLength: 40 },
      name: { type: "string", maxLength: 120 },
      collegeId: { type: "string" },
      departureDate: { type: "string", format: "date", description: "Batch Date." },
      flyStatus: { type: "string", enum: ["FLY", "NOT_FLY"], default: "NOT_FLY" },
      managedById: { type: "string", nullable: true, description: "Who Manage. Organization Admin only. It gives no permission." },
      destination: { type: "string", nullable: true, maxLength: 120 },
      capacity: { type: "integer", nullable: true, minimum: 1, maximum: 1000 },
    },
  },
  { batchNo: "13", name: "SAMARA 8th BATCH", collegeId: "college-id", departureDate: "2026-12-22", flyStatus: "NOT_FLY" },
);
const studentsBody = body(
  { type: "object", additionalProperties: false, required: ["studentIds"], properties: { studentIds: { type: "array", minItems: 1, maxItems: 100, items: { type: "string" } } } },
  { studentIds: ["student-id"] },
);
const NOT_FOUND = { "404": { description: "The batch was not found in this organization." } };
const conflict = (description: string) => ({ ...NOT_FOUND, "409": { description } });
const batchId = path("batchId", "Batch ID.");
const base = "/api/organization/batches";

export const batchPaths: Record<string, Record<string, unknown>> = {
  [base]: {
    ...list("List batches"),
    post: operation("Create a batch", "batches:create", { requestBody: batchBody }, { "201": reply("Batch created."), "409": { description: "The Batch No or name is already used." } }),
  },
  [`${base}/summary`]: { get: operation("Dashboard totals", "") },
  [`${base}/reference-data`]: { get: operation("Names for filters and the batch form", "") },
  [`${base}/permission-history`]: { get: operation("Who changed batch permissions (Organization Admin only)", "", { parameters: PAGE }) },
  [`${base}/students/apply`]: list("Batch Apply list", "batches:apply"),
  [`${base}/students/assigned`]: list("Batch Assign List: documents not complete"),
  [`${base}/students/final`]: list("Batch Final List: invitation, visa and ticket complete"),
  [`${base}/students/{studentId}/files/{kind}`]: {
    get: operation("View a file of a student who is in a batch", "", { parameters: [path("studentId", "Student ID."), path("kind", "invitation, visa or ticket.")] }, { "200": { description: "The private file." }, "404": { description: "The file is not available." } }),
  },
  [`${base}/export/batches`]: download("Export batches", "batches:export"),
  [`${base}/export/apply`]: download("Export Batch Apply", "batches:export and batches:apply"),
  [`${base}/export/assigned`]: download("Export the Assign List", "batches:export"),
  [`${base}/export/final`]: download("Export the Final List", "batches:export"),
  [`${base}/{batchId}`]: {
    put: operation("Update a batch", "batches:edit", { parameters: [batchId], requestBody: batchBody }, conflict("The Batch No or name is used, or the new college or capacity does not fit the students.")),
    delete: operation("Delete an empty batch", "batches:delete", { parameters: [batchId] }, conflict("The batch still has students.")),
  },
  [`${base}/{batchId}/history`]: { get: operation("Batch history", "", { parameters: [batchId, ...PAGE] }, NOT_FOUND) },
  [`${base}/{batchId}/eligible-students`]: { get: operation("Students for this batch. blockedReason says why the visa does not allow one to join", "batches:add-students", { parameters: [batchId, ...FILTERS, ...PAGE] }, conflict("The batch has no college yet.")) },
  [`${base}/{batchId}/students`]: {
    post: operation("Add students to a batch", "batches:add-students or batches:apply", { parameters: [batchId], requestBody: studentsBody }, conflict("A student is already in a batch, is not eligible, can no longer fly on the visa by the batch date (VISA_FLY_LIMIT), or the batch is full. Nobody is added.")),
  },
  [`${base}/{batchId}/students/{studentId}/luggage`]: {
    post: operation("Mark luggage as added, once, while the student can still fly on the visa", "batches:add-students", { parameters: [batchId, path("studentId", "Student ID.")] }, { "409": { description: "The student is not in this batch, luggage was already added, or the student cannot fly on the visa." } }),
  },
  [`${base}/{batchId}/students/remove`]: {
    post: operation("Remove students from a batch", "batches:remove-students", { parameters: [batchId], requestBody: studentsBody }, conflict("A student is no longer in this batch.")),
  },
};

/** API documentation of the Exam Batch module. swagger.ts adds it to the published document. */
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
const list = (maxItems: number) => ({ type: "array", minItems: 1, maxItems, items: { type: "string" } });
const type = { type: "string", enum: ["WRITTEN", "INTERVIEW"] };
const details = {
  name: { type: "string", maxLength: 120 },
  examAt: { type: "string", format: "date-time" },
  meetingUrl: { type: "string", nullable: true, maxLength: 500, description: "Must start with https://." },
  instructions: { type: "string", nullable: true, maxLength: 1000 },
};
const PAGE = [
  query("search", "Text to find."),
  query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
  query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
];
const FAILS = { "404": { description: "Not found in this organization." }, "409": { description: "The batch or a student does not allow this now. Nothing is saved." } };
const base = "/api/organization/exam-batches";
const batch = path("batchId"), member = path("memberId");

export const examBatchPaths: Record<string, Record<string, unknown>> = {
  [base]: {
    get: operation("List exam batches", { parameters: [...PAGE, query("type", "Exam type.", type)] }),
    post: operation("Create an exam batch with students", body({ ...details, type, applicationIds: list(100) }, ["name", "type", "examAt", "applicationIds"]), { "201": { description: "Created." }, ...FAILS }),
  },
  [`${base}/summary`]: { get: operation("Students by exam status") },
  [`${base}/students`]: {
    get: operation("Students whose translation is received, with their exam status", { parameters: [...PAGE, query("status", "Exam status.", { type: "string", enum: ["PENDING", "SCHEDULED", "PASSED", "FAILED"] })] }),
  },
  [`${base}/eligible`]: { get: operation("Students who can join an exam of this type", { parameters: [...PAGE, { ...query("type", "Exam type.", type), required: true }] }) },
  [`${base}/{batchId}`]: {
    get: operation("One exam batch with its students and messages", { parameters: [batch] }, FAILS),
    put: operation("Change an exam batch. A new time or link clears the sent marks", { parameters: [batch], ...body(details, ["name", "examAt"]) }, FAILS),
    delete: operation("Delete an empty exam batch", { parameters: [batch] }, FAILS),
  },
  [`${base}/{batchId}/students`]: { post: operation("Add students", { parameters: [batch], ...body({ applicationIds: list(100) }, ["applicationIds"]) }, FAILS) },
  [`${base}/{batchId}/students/{memberId}`]: { delete: operation("Remove a student without a result", { parameters: [batch, member] }, FAILS) },
  [`${base}/{batchId}/students/{memberId}/move`]: {
    post: operation("Move a student without a result to another batch", { parameters: [batch, member], ...body({ toBatchId: { type: "string" } }, ["toBatchId"]) }, FAILS),
  },
  [`${base}/{batchId}/students/{memberId}/result`]: {
    post: operation("Set the exam result", { parameters: [batch, member], ...body({ result: { type: "string", enum: ["PENDING", "PASSED", "FAILED"] } }, ["result"]) }, FAILS),
  },
  [`${base}/{batchId}/send-email`]: { post: operation("Email the exam details", { parameters: [batch], ...body({ memberIds: list(10) }, ["memberIds"]) }, FAILS) },
  [`${base}/{batchId}/whatsapp-opened`]: { post: operation("Record that the WhatsApp message was opened", { parameters: [batch], ...body({ memberIds: list(10) }, ["memberIds"]) }, FAILS) },
};

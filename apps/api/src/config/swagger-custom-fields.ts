/** API documentation of the extra form fields. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const envelope = { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {} } };
const operation = (permission: string, summary: string, extra: Json = {}, success = "200") => ({
  summary,
  description: `INTERNAL workspaces only. Needs ${permission} for the whole organization.`,
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    [success]: { description: "Done. A change returns the whole form with its fields.", content: { "application/json": { schema: envelope } } },
    "400": { description: "The details are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The permission is missing, or the workspace is not INTERNAL." },
    ...(extra.parameters
      ? {
          "404": { description: "The form or the field does not exist." },
          "409": { description: "The name is taken or built in, an option is used, the form has 30 fields, the CRM needs the field, or the list has changed meanwhile." },
        }
      : {}),
  },
});
const form = { name: "form", in: "path", required: true, schema: { type: "string", enum: ["lead", "application", "consultancy-payment"] } };
const fieldId = { name: "fieldId", in: "path", required: true, schema: { type: "string" } };
const fieldKey = { name: "fieldKey", in: "path", required: true, schema: { type: "string" }, description: "The key of one of the CRM's own fields, from builtInFields." };
const body = (properties: Json, required: string[] = []) => ({
  requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, ...(required.length ? { required } : {}), properties } } } },
});
const details = {
  label: { type: "string", minLength: 1, maxLength: 100 },
  hint: { type: "string", nullable: true, maxLength: 200 },
  isRequired: { type: "boolean" },
  options: {
    type: "array",
    maxItems: 100,
    description: "DROPDOWN only: the whole list in its order. An option without id is new. A used option cannot be left out, only switched off.",
    items: { type: "object", additionalProperties: false, required: ["label"], properties: { id: { type: "string" }, label: { type: "string", maxLength: 100 }, isActive: { type: "boolean", default: true } } },
  },
};
const answers = {
  type: "object",
  description: "INTERNAL workspaces only. The extra fields of the form, by field ID. Text, number (-12.5), date (2027-01-31), option ID, or YES / NO. Empty text or null clears a field. A field that is left out stays as it is, but every required one must have a value afterwards.",
  additionalProperties: { type: "string", nullable: true },
};
const base = "/api/organization/custom-fields";

export const customFieldPaths: Record<string, Record<string, unknown>> = {
  [base]: { get: operation("custom-fields:view", "The three forms with their extra fields, also the deleted ones that still have values, and the CRM's own fields") },
  [`${base}/{form}/fields`]: {
    post: operation("custom-fields:add", "Add a field", {
      parameters: [form],
      ...body({ ...details, type: { type: "string", enum: ["TEXT", "NUMBER", "DATE", "DROPDOWN", "CHECKBOX"], description: "Cannot be changed later." } }, ["label", "type"]),
    }, "201"),
  },
  [`${base}/{form}/order`]: {
    put: operation("custom-fields:edit", "Set the order of the fields", {
      parameters: [form],
      ...body({ fieldIds: { type: "array", items: { type: "string" }, description: "The IDs of all shown fields, in the new order." } }, ["fieldIds"]),
    }),
  },
  [`${base}/{form}/fields/{fieldId}`]: {
    patch: operation("custom-fields:edit", "Change a field", {
      parameters: [form, fieldId],
      ...body({ ...details, version: { type: "string", description: "Needed with options: the version of the field the list was read with." } }),
    }),
    delete: operation("custom-fields:delete", "Delete a field. One with saved values is only hidden", { parameters: [form, fieldId] }),
  },
  [`${base}/{form}/fields/{fieldId}/restore`]: {
    post: operation("custom-fields:delete", "Show a hidden field again", { parameters: [form, fieldId] }),
  },
  [`${base}/{form}/built-in/{fieldKey}`]: {
    patch: operation("custom-fields:edit", "Change the name or help text of one of the CRM's own fields. Only the form changes", {
      parameters: [form, fieldKey],
      ...body({
        label: { type: "string", nullable: true, minLength: 1, maxLength: 100, description: "Null puts the original name back." },
        hint: { type: "string", nullable: true, maxLength: 200, description: "Null puts the original help text back." },
      }),
    }),
    delete: operation("custom-fields:delete", "Hide one of the CRM's own fields from the form. Saved values are kept", { parameters: [form, fieldKey] }),
  },
  [`${base}/{form}/built-in/{fieldKey}/restore`]: {
    post: operation("custom-fields:delete", "Show a hidden field of the CRM again", { parameters: [form, fieldKey] }),
  },
  "/api/organization/admissions/applications/{applicationId}/custom-fields": {
    patch: {
      ...operation("", "Save the Additional Details of an application", {
        parameters: [{ name: "applicationId", in: "path", required: true, schema: { type: "string" } }],
        ...body({ customFields: answers }, ["customFields"]),
      }),
      description: "INTERNAL workspaces only. Needs applications:manage or students:write, and an account that can open the application. Returns the fields with their values.",
    },
  },
};

/** Creating and updating a lead also take the extra fields of the form. */
export const describeLeadCustomFields = (paths: Record<string, unknown>) => {
  type LeadOperation = { requestBody: { content: { "application/json": { schema: Json } } } };
  const leads = paths as Record<string, { post: LeadOperation; patch: LeadOperation }>;
  for (const operation of [leads["/api/crm/leads"]!.post, leads["/api/crm/leads/{id}"]!.patch]) {
    const content = operation.requestBody.content["application/json"];
    content.schema = { allOf: [content.schema, { type: "object", properties: { customFields: answers } }] };
  }
};

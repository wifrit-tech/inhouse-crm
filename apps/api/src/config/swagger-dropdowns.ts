/** API documentation of the dropdown options. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const operation = (permission: string, summary: string, extra: Json = {}, success = "200") => ({
  summary,
  description: `INTERNAL workspaces only. Needs ${permission} for the whole organization.`,
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    [success]: {
      description: "Done. A change returns the whole dropdown with its new options.",
      content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {} } } } },
    },
    "400": { description: "The details are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The permission is missing, or the workspace is not INTERNAL." },
    ...(extra.parameters
      ? {
          "404": { description: "The dropdown or the option does not exist." },
          "409": { description: "The name is taken, the option is used or needed by the CRM, or the list has changed meanwhile." },
        }
      : {}),
  },
});
const key = { name: "key", in: "path", required: true, description: "Dropdown key, such as lead-source or exam-mode.", schema: { type: "string" } };
const optionId = { name: "optionId", in: "path", required: true, schema: { type: "string" } };
const body = (properties: Json, required: string[]) => ({
  requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required, properties } } } },
});
const label = { type: "string", minLength: 1, maxLength: 100 };
const base = "/api/organization/dropdowns";

export const dropdownPaths: Record<string, Record<string, unknown>> = {
  [base]: { get: operation("dropdowns:view", "Every dropdown with all its options, also the ones switched off") },
  [`${base}/{key}/options`]: {
    post: operation("dropdowns:add", "Add an option", {
      parameters: [key],
      ...body({ label, worksLike: { type: "string", description: "Code of the built-in option it works like. Needed when the dropdown says needsWorksLike." } }, ["label"]),
    }, "201"),
  },
  [`${base}/{key}/order`]: {
    put: operation("dropdowns:edit", "Set the order of the options", {
      parameters: [key],
      ...body({ optionIds: { type: "array", items: { type: "string" }, description: "The IDs of all options of the dropdown, in the new order." } }, ["optionIds"]),
    }),
  },
  [`${base}/{key}/options/{optionId}`]: {
    patch: operation("dropdowns:edit", "Rename an option", { parameters: [key, optionId], ...body({ label }, ["label"]) }),
    delete: operation("dropdowns:delete", "Delete an added option that nothing uses", { parameters: [key, optionId] }),
  },
  [`${base}/{key}/options/{optionId}/status`]: {
    put: operation("dropdowns:edit", "Switch an option on or off", { parameters: [key, optionId], ...body({ isActive: { type: "boolean" } }, ["isActive"]) }),
  },
};

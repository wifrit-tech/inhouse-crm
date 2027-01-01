import { LAYOUT_PAGE_KEYS } from "@crm/shared";

/** API documentation of Settings > Layouts. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const column = (extra: Json = {}) => ({ type: "object", properties: { key: { type: "string" }, shown: { type: "boolean" }, ...extra } });
const listLayout = {
  type: "object",
  nullable: true,
  description: "INTERNAL workspaces only, and only after a layout was published. Without it, or when it cannot be read, the page shows its original columns. Hiding a column is not a permission: its data is still in the answer.",
  properties: {
    order: { type: "array", items: { type: "string" }, description: "The shown columns. A custom field is field:<its ID>." },
    hidden: { type: "array", items: { type: "string" }, description: "The CRM's own columns that are hidden." },
    fields: { type: "array", items: { type: "object", properties: { id: { type: "string" }, label: { type: "string" }, type: { type: "string" }, options: { type: "array", items: { type: "object" } } } } },
  },
};
const page = {
  type: "object",
  properties: {
    key: { type: "string", enum: LAYOUT_PAGE_KEYS }, label: { type: "string" }, path: { type: "string" }, hasNumbers: { type: "boolean" }, hasExport: { type: "boolean" }, hasCustomFields: { type: "boolean" },
    version: { type: "integer", description: "Send it back with the next change." },
    hasDraft: { type: "boolean" }, isPublished: { type: "boolean" }, publishedAt: { type: "string", format: "date-time", nullable: true }, publishedBy: { type: "string", nullable: true },
    columns: { type: "array", items: column({ label: { type: "string" }, isNew: { type: "boolean" }, isFixed: { type: "boolean" }, isCustom: { type: "boolean" } }) },
    draftLayout: listLayout,
  },
};
const pageParameter = { name: "page", in: "path", required: true, schema: { type: "string", enum: LAYOUT_PAGE_KEYS } };
const version = { type: "integer", minimum: 0, description: "The version the layout was read with." };
const operation = (permission: string, summary: string, properties?: Json) => ({
  summary,
  description: `INTERNAL workspaces only. Needs ${permission} for the whole organization.`,
  security: [{ cookieAuth: [] }],
  ...(properties
    ? {
        parameters: [pageParameter],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: Object.keys(properties), properties } } } },
      }
    : {}),
  responses: {
    "200": {
      description: "Done.",
      content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: properties ? page : { type: "array", items: page } } } } },
    },
    ...(properties
      ? {
          "400": { description: "The change is not valid, or it hides a column that is always shown." },
          "404": { description: "The page does not exist." },
          "409": { description: "Somebody else changed the layout (LAYOUT_CHANGED), or there is no draft (NO_DRAFT)." },
        }
      : {}),
    "401": { description: "The session has ended." },
    "403": { description: "The permission is missing, or the workspace is not INTERNAL." },
  },
});
const base = "/api/organization/layouts";

export const layoutPaths: Record<string, Record<string, unknown>> = {
  [base]: { get: operation("layouts:edit or layouts:publish", "The ten list pages with their columns, drafts and published layouts") },
  [`${base}/{page}/draft`]: {
    put: operation("layouts:edit", "Save a draft. Nobody else sees it", {
      columns: { type: "array", items: { ...column(), additionalProperties: false, required: ["key", "shown"] }, description: "Every column of the page in its new order." },
      version,
    }),
  },
  [`${base}/{page}/draft/discard`]: { post: operation("layouts:edit", "Remove the draft", { version }) },
  [`${base}/{page}/publish`]: { post: operation("layouts:publish", "Show the draft to everybody", { version }) },
  [`${base}/{page}/reset`]: { post: operation("layouts:publish", "Bring back the original columns. The draft is removed too", { version }) },
};

/** The preview of the two lists that can show custom fields. */
export const describeListLayouts = (paths: Record<string, unknown>) => {
  type List = { get?: { parameters?: unknown[] } } | undefined;
  const draft = { name: "layout", in: "query", required: false, schema: { type: "string", enum: ["draft"] }, description: "INTERNAL workspaces only: the preview of a draft. Ignored without layouts:edit or layouts:publish." };
  const view = { name: "view", in: "query", required: false, schema: { type: "string", enum: ["exam-interview"] }, description: "The page that asks, so it gets its own layout. The rows are the same." };
  for (const [path, added] of [["/api/crm/leads", [draft]], ["/api/organization/admissions/applications", [draft, view]]] as const) {
    const list = (paths[path] as List)?.get;
    if (list) list.parameters = [...(list.parameters ?? []), ...added];
  }
};

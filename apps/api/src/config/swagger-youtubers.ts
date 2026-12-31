/** API documentation of YouTuber logins. swagger.ts adds it to the published document. */
const tenant = [{ cookieAuth: [] }];
const reply = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
});
const ERRORS = {
  "400": { description: "The details are not valid." },
  "401": { description: "The session has ended." },
  "403": { description: "Not allowed, or the workspace is not INTERNAL." },
};
const STAFF = "INTERNAL workspaces only. Requires users:manage.";
const id = { name: "youTuberId", in: "path", required: true, schema: { type: "string" } };
const operation = (summary: string, description: string, extra: Record<string, unknown> = {}, responses: Record<string, unknown> = {}) => ({
  summary, description, security: tenant, ...extra, responses: { "200": reply("Done."), ...ERRORS, ...responses },
});
const page = { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } };

export const youTuberPaths = {
  "/api/organization/youtubers": {
    get: operation("List YouTubers", STAFF, {
      parameters: [page, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } }, { name: "search", in: "query", schema: { type: "string", maxLength: 200 } }],
    }),
    post: operation("Create a YouTuber login", `${STAFF} Needs CSRF. Emails a link to create a password, valid for 7 days.`, {
      requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["name", "email", "phone", "stateId"], properties: { name: { type: "string", minLength: 2, maxLength: 160 }, email: { type: "string", format: "email" }, phone: { type: "string", description: "Ten-digit Indian mobile number; 0 or +91 in front is allowed." }, stateId: { type: "string" } } } } } },
    }, { "201": reply("Created."), "409": { description: "The email or name is already used." } }),
  },
  "/api/organization/youtubers/states": { get: operation("List states for the form", STAFF) },
  "/api/organization/youtubers/{youTuberId}/resend-invite": { post: operation("Send the invitation again", `${STAFF} Needs CSRF. The earlier link stops working.`, { parameters: [id] }, { "404": { description: "Not found." }, "409": { description: "The password was already created, or the login is disabled." } }) },
  "/api/organization/youtubers/{youTuberId}/status": {
    patch: operation("Activate or deactivate a login", `${STAFF} Needs CSRF. Deactivating also ends open sessions.`, {
      parameters: [id],
      requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["active"], properties: { active: { type: "boolean" } } } } } },
    }, { "404": { description: "Not found." } }),
  },
  "/api/youtuber/me/dashboard": { get: operation("Get the YouTuber's own dashboard", "Active YouTuber logins only. Returns the profile, counts and the five newest students.") },
  "/api/youtuber/me/students": { get: operation("List own students", "Active YouTuber logins only. Search matches name, phone or email.", { parameters: [page, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } }, { name: "search", in: "query", schema: { type: "string", maxLength: 200 } }] }) },
  "/api/youtuber/me/students/{leadId}": { get: operation("Get one of the YouTuber's own students", "Active YouTuber logins only. Returns details, assignment history and up to 100 activities, without staff notes and reasons.", { parameters: [{ name: "leadId", in: "path", required: true, schema: { type: "string" } }] }, { "404": { description: "Not found, or credited to someone else." } }) },
  "/api/youtuber/me/profile": {
    get: operation("Get own settings", "Active YouTuber logins only. Also returns the states for the form."),
    patch: operation("Update own details", "Needs CSRF. currentPassword is required only when the email changes.", {
      requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["name", "email", "phone", "stateId"], properties: { name: { type: "string" }, email: { type: "string", format: "email" }, phone: { type: "string" }, stateId: { type: "string" }, currentPassword: { type: "string", format: "password" } } } } } },
    }, { "409": { description: "The email or name is already used." } }),
  },
  "/api/youtuber/me/password": {
    post: operation("Change own password", "Needs CSRF. Signs out the YouTuber's other devices.", {
      requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["currentPassword", "newPassword"], properties: { currentPassword: { type: "string", format: "password" }, newPassword: { type: "string", format: "password" } } } } } },
    }),
  },
  "/api/youtuber/me/photo": {
    get: { ...operation("Get own photo", "Returns the image itself, never a link."), responses: { ...ERRORS, "200": { description: "The photo.", content: { "image/jpeg": {}, "image/png": {} } }, "404": { description: "No photo." } } },
    put: operation("Set own photo", "Needs CSRF. JPG or PNG, up to 2 MB.", {
      requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["file"], properties: { file: { type: "string", format: "binary" } } } } } },
    }, { "413": { description: "Larger than 2 MB." }, "415": { description: "Not a JPG or PNG." } }),
    delete: operation("Remove own photo", "Needs CSRF."),
  },
};

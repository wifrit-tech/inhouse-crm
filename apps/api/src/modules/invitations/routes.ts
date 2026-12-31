import { Router, type Request } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { account, asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { parseSingleFile } from "../student/upload.js";
import { invitationListSchema, invitationSummary, listInvitations } from "./list.js";
import { datesSchema, findInvitation, saveInvitationFile, setInvitationDates, setInvitationStatus, statusSchema } from "./service.js";

export const invitationRouter = Router();

const DATES = "Enter the entry date and the expiry date. The expiry date must be after the entry date.";

const guard = withTenant("applications:manage");

/** INTERNAL workspaces only. The module belongs to the Organization Admin, whatever permissions others hold. */
const invitationAdmin = async (req: Request) => {
  const a = await account(req);
  if (!a.isAdmin) throw new ApiError(403, "FORBIDDEN", "Only an Organization Admin can manage invitations.");
  return a;
};

invitationRouter.get("/", guard, asyncRoute(async (req, res) => {
  const a = await invitationAdmin(req);
  const query = parseQuery(invitationListSchema, req);
  const { rows, total } = await listInvitations(a.organizationId, query);
  sendResponse(res, 200, "Invitation list retrieved.", rows, pageMeta(total, query));
}));

invitationRouter.get("/summary", guard, asyncRoute(async (req, res) => {
  const a = await invitationAdmin(req);
  sendResponse(res, 200, "Invitation totals retrieved.", await invitationSummary(a.organizationId));
}));

invitationRouter.post("/status", guard, asyncRoute(async (req, res) => {
  const a = await invitationAdmin(req);
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", `Select between 1 and 100 students and choose a new status. For Received: ${DATES}`);
  sendResponse(res, 200, "Invitation status changed.", await setInvitationStatus(a, parsed.data));
}));

invitationRouter.put("/:applicationId/dates", guard, asyncRoute(async (req, res) => {
  const a = await invitationAdmin(req);
  const parsed = datesSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", DATES);
  sendResponse(res, 200, "Dates saved.", await setInvitationDates(a, String(req.params.applicationId), parsed.data));
}));

invitationRouter.post("/:applicationId/file", guard, asyncRoute(async (req, res) => {
  const a = await invitationAdmin(req);
  const applicationId = String(req.params.applicationId);
  // Checked before the file is read.
  await findInvitation(a.organizationId, applicationId);
  const upload = await parseSingleFile(req, { studentDocument: true });
  const dates = datesSchema.safeParse({ entryDate: upload.fields.entryDate, expiryDate: upload.fields.expiryDate });
  if (!dates.success) throw new ApiError(400, "VALIDATION_ERROR", DATES);
  sendResponse(res, 201, "Invitation saved.", await saveInvitationFile(a, applicationId, upload.file, dates.data));
}));

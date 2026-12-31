import { Router } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { ADMISSION_CELL_VIEW, admissionCellUser } from "./access.js";
import { admissionCellReferenceData, applicationListQuery, listAdmissionCellApplications } from "./application-list.js";

/** Admission Cell: 1st and 2nd College Apply. Read only. A new route also goes into admission-role-boundary.ts. */
export const admissionCellRouter = Router();

admissionCellRouter.get(
  "/applications",
  withTenant(ADMISSION_CELL_VIEW),
  asyncRoute(async (req, res) => {
    const user = await admissionCellUser(req);
    const query = parseQuery(applicationListQuery, req);
    const { rows, total } = await listAdmissionCellApplications(user, query);
    sendResponse(res, 200, "Applications retrieved.", rows, pageMeta(total, query));
  }),
);

admissionCellRouter.get(
  "/reference-data",
  withTenant(ADMISSION_CELL_VIEW),
  asyncRoute(async (req, res) => {
    const user = await admissionCellUser(req);
    sendResponse(res, 200, "Filter options retrieved.", await admissionCellReferenceData(user));
  }),
);

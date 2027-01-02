import { Router } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { hardCopyReferenceData } from "../hard-copies/student-list.js";
import { HANDOVER_MANAGE, HANDOVER_VIEW, handoverUser } from "./access.js";
import { readHandoverForm } from "./form.js";
import { historyQuery, listHandovers, listStudentsWithPapers, withUsQuery } from "./list.js";
import { createReceipt } from "./receipt-pdf.js";
import { handOver } from "./save.js";
import { handoverStats } from "./stats.js";
import { getHandoverStudent } from "./student.js";

/**
 * Document Handover: paper documents go back to the student against two signatures. A handover is never changed or deleted.
 * Every route also needs leads:read, which `handoverUser` checks. A new route also goes into admission-role-boundary.ts.
 */
export const documentHandoverRouter = Router();

const slice = ({ page, pageSize }: { page: number; pageSize: number }) => ({ limit: pageSize, offset: (page - 1) * pageSize });

documentHandoverRouter.get(
  "/",
  withTenant(HANDOVER_VIEW),
  asyncRoute(async (req, res) => {
    const user = await handoverUser(req);
    const query = parseQuery(withUsQuery, req);
    const { rows, total } = await listStudentsWithPapers(user, query, slice(query));
    sendResponse(res, 200, "Students retrieved.", rows, pageMeta(total, query));
  }),
);

documentHandoverRouter.get(
  "/stats",
  withTenant(HANDOVER_VIEW),
  asyncRoute(async (req, res) => {
    sendResponse(res, 200, "Numbers retrieved.", await handoverStats(await handoverUser(req)));
  }),
);

documentHandoverRouter.get(
  "/history",
  withTenant(HANDOVER_VIEW),
  asyncRoute(async (req, res) => {
    const user = await handoverUser(req);
    const query = parseQuery(historyQuery, req);
    const { rows, total } = await listHandovers(user, query, slice(query));
    sendResponse(res, 200, "Handovers retrieved.", rows, pageMeta(total, query));
  }),
);

documentHandoverRouter.get(
  "/reference-data",
  withTenant(HANDOVER_VIEW),
  asyncRoute(async (req, res) => {
    const { branches, racks } = await hardCopyReferenceData(await handoverUser(req));
    sendResponse(res, 200, "Filter options retrieved.", { branches, racks });
  }),
);

documentHandoverRouter.get(
  "/students/:studentId",
  withTenant(HANDOVER_VIEW),
  asyncRoute(async (req, res) => {
    const user = await handoverUser(req);
    sendResponse(res, 200, "Documents retrieved.", await getHandoverStudent(user, String(req.params.studentId)));
  }),
);

documentHandoverRouter.post(
  "/students/:studentId",
  withTenant(HANDOVER_MANAGE),
  asyncRoute(async (req, res) => {
    const user = await handoverUser(req, HANDOVER_MANAGE);
    const form = await readHandoverForm(req, res);
    sendResponse(res, 200, "Documents handed over.", await handOver(user, String(req.params.studentId), form));
  }),
);

documentHandoverRouter.get(
  "/:handoverId/receipt",
  withTenant(HANDOVER_VIEW),
  asyncRoute(async (req, res) => {
    const { fileName, body } = await createReceipt(await handoverUser(req), String(req.params.handoverId));
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    res.send(body);
  }),
);

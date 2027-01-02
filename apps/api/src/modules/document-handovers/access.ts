import type { Request } from "express";
import { paperUser } from "../hard-copies/access.js";

export const HANDOVER_VIEW = "document-handovers:read";
export const HANDOVER_MANAGE = "document-handovers:manage";

/**
 * Use after `withTenant(<permission of the route>)`, in every route. It also needs leads:read, and shows only the students
 * whose leads this person sees in the CRM. The permissions of the Hard Copy page open nothing here.
 */
export const handoverUser = (req: Request, action?: typeof HANDOVER_MANAGE) =>
  paperUser(req, [HANDOVER_VIEW, ...(action ? [action] : [])]);

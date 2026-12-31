import type { Request } from "express";
import { account } from "../admissions/route-support.js";
import { documentUser, type DocumentUser } from "../documents/access.js";

/** Opens the module. It gives no access to an application itself, which keeps its own rules. */
export const ADMISSION_CELL_VIEW = "admission-cell:read";

export interface AdmissionCellUser extends DocumentUser {
  /** Admission staff see only applications they may also open in their portal, whatever their branches. */
  officer: boolean;
}

/**
 * Use after `withTenant(ADMISSION_CELL_VIEW)`. INTERNAL workspaces only. Everybody except Admission staff has the scope
 * of the Documents module: the Admin everyone, a counsellor their own students, and others those of their branches.
 */
export const admissionCellUser = async (req: Request): Promise<AdmissionCellUser> => {
  const { organizationId, userId, role } = await account(req);
  return role === "ADMISSION"
    ? { organizationId, userId, ownOnly: false, branchIds: null, officer: true }
    : { ...(await documentUser(req)), officer: false };
};

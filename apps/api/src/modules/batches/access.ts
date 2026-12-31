import type { Request } from "express";
import { BATCH_ACTION_PERMISSIONS } from "@crm/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { account } from "../admissions/route-support.js";

/** Opens the module. Every batch route needs it, on top of the action permission. */
export const BATCH_VIEW = "batches:read";
export type BatchAction = (typeof BATCH_ACTION_PERMISSIONS)[number];

const forbidden = () =>
  new ApiError(
    403,
    "FORBIDDEN",
    "You do not have permission to do this. Ask your Organization Admin if you need it.",
  );

/** Only the drawer route that sets one student's batch still uses this. Everything else goes by permission. */
export const batchAdmin = async (req: Request) => {
  const a = await account(req);
  if (!a.isAdmin)
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only an Organization Admin can manage batches.",
    );
  return a;
};

/**
 * Use after `withTenant(BATCH_VIEW)`. Each argument is needed; an array means that any one of its permissions is enough.
 * Batches have no owner, so a permission counts only for the whole organization. Being "Who Manage" gives nothing.
 */
export const batchUser = async (
  req: Request,
  ...required: Array<BatchAction | readonly BatchAction[]>
) => {
  const a = await account(req);
  if (req.recordScope !== "ALL") throw forbidden();
  if (a.isAdmin) return a;
  const has = async (permission: BatchAction) =>
    (await getUserEffectivePermissionScope(
      tenantPrisma as unknown as PrismaClient,
      a.organizationId,
      a.userId,
      permission,
    )) === "ALL";
  for (const item of required) {
    const anyOf = typeof item === "string" ? [item] : item;
    if (!(await Promise.all(anyOf.map(has))).includes(true)) throw forbidden();
  }
  return a;
};

export type BatchUser = Awaited<ReturnType<typeof batchUser>>;

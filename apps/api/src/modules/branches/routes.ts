import { Router } from "express";
import type { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError, sendError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { assertBoundLookupValueId } from "../lookups/field-binding.js";
import { listLookupValues } from "../lookups/service.js";
import { BRANCH_TYPE_CATEGORY, branchCreateSchema, branchListSchema, branchUpdateSchema, buildBranchWhere, type BranchInput } from "./schema.js";

export const branchRouter = Router();
const normalized = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("en-US");
const actor = (req: AuthRequest) => req.auth!;

const parseInput = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const parsed = schema.safeParse(value ?? {});
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Check the branch details.");
  return parsed.data;
};

/** Checks only changed values, so a branch can keep a state, manager or type that is now inactive. */
const assertBranchReferences = async (
  tx: PrismaClient,
  organizationId: string,
  input: BranchInput,
  current?: { id: string; stateId: string; managerId: string | null; branchTypeId: string | null },
) => {
  if (input.branchName) {
    const [duplicate] = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Branch" WHERE "organizationId" = ${organizationId} AND lower(btrim("branchName")) = lower(btrim(${input.branchName})) AND "id" <> ${current?.id ?? ""} LIMIT 1`;
    if (duplicate) throw new ApiError(409, "CONFLICT", "A branch with this name already exists.");
  }
  if (input.stateId && input.stateId !== current?.stateId && !(await tx.state.findFirst({ where: { id: input.stateId, isActive: true }, select: { id: true } })))
    throw new ApiError(400, "VALIDATION_ERROR", "Choose an active state.");
  if (input.managerId && input.managerId !== current?.managerId && !(await tx.user.findFirst({ where: { id: input.managerId, organizationId, status: "ACTIVE", role: { in: ["COUNSELLOR", "CRM_ORGANIZATION_ADMIN", "SALES_MANAGER"] } }, select: { id: true } })))
    throw new ApiError(400, "INVALID_BRANCH_MANAGER", "Choose an active branch employee in this organization.");
  if (input.branchTypeId !== current?.branchTypeId)
    await assertBoundLookupValueId(tx, organizationId, BRANCH_TYPE_CATEGORY, input.branchTypeId);
};

branchRouter.get("/reference-data", withTenant("branches:read"), async (req, res) => {
  const [states, employees, branchTypes] = await Promise.all([
    tenantPrisma.state.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, countryId: true } }),
    tenantPrisma.user.findMany({ where: { status: "ACTIVE", role: { in: ["COUNSELLOR", "CRM_ORGANIZATION_ADMIN", "SALES_MANAGER"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, role: true } }),
    listLookupValues(actor(req as AuthRequest).organizationId, { category: BRANCH_TYPE_CATEGORY, includeInactive: false }),
  ]);
  sendResponse(res, 200, "Branch reference data retrieved successfully.", { states, employees, branchTypes: branchTypes.map(({ id, label }) => ({ id, label })) });
});

branchRouter.get("/", withTenant("branches:read"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const filters = parseInput(branchListSchema, req.query);
  const scope = req.recordScope ?? "NONE";
  const user = scope === "ALL" ? null : await tenantPrisma.user.findFirst({ where: { id: auth.userId, organizationId: auth.organizationId }, select: { managedBranches: { where: { isActive: true }, select: { id: true } }, branchLinks: { select: { branchId: true } } } });
  const permittedBranchIds = user ? [...new Set([...user.managedBranches.map((branch) => branch.id), ...user.branchLinks.map((link) => link.branchId)])] : null;
  const where = buildBranchWhere(auth.organizationId, permittedBranchIds, filters);
  const [items, total] = await Promise.all([tenantPrisma.branch.findMany({
    where,
    include: { state: { select: { id: true, name: true } }, branchType: { select: { id: true, label: true } }, organization: { select: { name: true } }, manager: { select: { id: true, name: true } }, areas: { where: { isActive: true }, include: { values: { where: { isActive: true } } } }, users: { include: { user: { select: { id: true, name: true, role: true, status: true } } } }, _count: { select: { leads: true } } },
    orderBy: { branchNumber: "asc" },
    skip: (filters.page - 1) * filters.limit,
    take: filters.limit,
  }), tenantPrisma.branch.count({ where })]);
  sendResponse(res, 200, "Branches retrieved successfully.", { items, total, page: filters.page, limit: filters.limit, totalPages: Math.max(1, Math.ceil(total / filters.limit)) });
});

branchRouter.get("/:id/team", withTenant("branches:read"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const branch = await tenantPrisma.branch.findFirst({ where: { id: String(req.params.id), organizationId: auth.organizationId }, select: { id: true, managerId: true, users: { select: { userId: true } } } });
  if (!branch) return sendError(req, res, 404, "NOT_FOUND", "Branch not found.");
  if (req.recordScope !== "ALL" && branch.managerId !== auth.userId && !branch.users.some(({ userId }) => userId === auth.userId)) return sendError(req, res, 403, "FORBIDDEN", "This branch is outside your permitted scope.");
  sendResponse(res, 200, "Branch team retrieved successfully.", branch.users.map(({ userId }) => userId));
});

branchRouter.put("/:id/team", withTenant("branches:manage"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const branchId = String(req.params.id);
  const userIds = req.body?.userIds;
  if (!Array.isArray(userIds) || userIds.some((id) => typeof id !== "string") || new Set(userIds).size !== userIds.length) return sendError(req, res, 400, "VALIDATION_ERROR", "Team members must be a list of unique employee IDs.");
  const result = await tenantTransaction(auth.organizationId, async (tx) => {
    const branch = await tx.branch.findFirst({ where: { id: branchId, organizationId: auth.organizationId }, select: { id: true, managerId: true, users: { select: { userId: true } } } });
    if (!branch) return null;
    if (req.recordScope !== "ALL" && branch.managerId !== auth.userId) return { forbidden: true as const };
    // Only new members are checked. Someone already on the team may have been deactivated or hold another role.
    const added = (userIds as string[]).filter((id) => !branch.users.some(({ userId }) => userId === id));
    const employees = await tx.user.findMany({ where: { organizationId: auth.organizationId, id: { in: added }, status: "ACTIVE", role: { in: ["COUNSELLOR", "CRM_ORGANIZATION_ADMIN", "SALES_MANAGER"] } }, select: { id: true } });
    if (employees.length !== added.length) return { invalid: true as const };
    await tx.branchUser.deleteMany({ where: { organizationId: auth.organizationId, branchId } });
    if (userIds.length) await tx.branchUser.createMany({ data: (userIds as string[]).map((userId) => ({ organizationId: auth.organizationId, branchId, userId })) });
    await tx.auditLog.create({ data: { organizationId: auth.organizationId, actorUserId: auth.userId, action: "BRANCH_TEAM_UPDATED", recordType: "Branch", recordId: branchId, metadata: { memberCount: userIds.length } } });
    return { userIds };
  });
  if (!result) return sendError(req, res, 404, "NOT_FOUND", "Branch not found.");
  if ("forbidden" in result) return sendError(req, res, 403, "FORBIDDEN", "Only an organization-wide branch manager can change team membership.");
  if ("invalid" in result) return sendError(req, res, 400, "INVALID_TEAM_MEMBER", "Choose active counsellors or managers in this organization.");
  sendResponse(res, 200, "Branch team updated successfully.", result.userIds);
});

branchRouter.post("/", withTenant("branches:manage"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const input = parseInput(branchCreateSchema, req.body);
  const branch = await tenantTransaction(auth.organizationId, async (tx) => {
    await assertBranchReferences(tx, auth.organizationId, input);
    let branchNumber: number;
    for (;;) {
      const rows = await tx.$queryRaw<Array<{ branchNumber: number }>>`
        INSERT INTO "OrganizationBranchNumberCounter" ("organizationId", "nextBranchNumber", "updatedAt")
        VALUES (${auth.organizationId}, 2, CURRENT_TIMESTAMP)
        ON CONFLICT ("organizationId") DO UPDATE
        SET "nextBranchNumber" = "OrganizationBranchNumberCounter"."nextBranchNumber" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        RETURNING "nextBranchNumber" - 1 AS "branchNumber"
      `;
      branchNumber = Number(rows[0]?.branchNumber);
      const collision = await tx.branch.findFirst({ where: { organizationId: auth.organizationId, branchCode: String(branchNumber) }, select: { id: true } });
      if (!collision) break;
    }
    const created = await tx.branch.create({ data: { ...input, organizationId: auth.organizationId, branchCode: String(branchNumber), branchNumber } });
    await tx.auditLog.create({ data: { organizationId: auth.organizationId, actorUserId: auth.userId, action: "BRANCH_CREATED", recordType: "Branch", recordId: created.id, metadata: { branchNumber } } });
    return created;
  });
  sendResponse(res, 201, "Branch created successfully.", branch);
});

branchRouter.put("/:id", withTenant("branches:manage"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const id = String(req.params.id);
  const input = parseInput(branchUpdateSchema, req.body);
  const current = await tenantPrisma.branch.findFirst({ where: { id, organizationId: auth.organizationId }, include: { leads: { where: { lifecycleStatus: { notIn: ["CONVERTED", "LOST"] } }, select: { id: true } } } });
  if (!current) return sendError(req, res, 404, "NOT_FOUND", "Branch not found.");
  if (req.recordScope !== "ALL" && current.managerId !== auth.userId && !(await tenantPrisma.branchUser.findFirst({ where: { organizationId: auth.organizationId, branchId: id, userId: auth.userId }, select: { id: true } }))) return sendError(req, res, 403, "FORBIDDEN", "This branch is outside your permitted scope.");
  if (input.isActive === false && current.leads.length) return sendError(req, res, 409, "OPEN_LEADS_REQUIRE_REASSIGNMENT", "Reassign open leads before deactivating this branch.");
  const branch = await tenantTransaction(auth.organizationId, async (tx) => {
    await assertBranchReferences(tx, auth.organizationId, input, current);
    const updated = await tx.branch.update({ where: { id, organizationId: auth.organizationId }, data: input });
    await tx.auditLog.create({ data: { organizationId: auth.organizationId, actorUserId: auth.userId, action: "BRANCH_UPDATED", recordType: "Branch", recordId: id, metadata: { isActive: updated.isActive } } });
    return updated;
  });
  sendResponse(res, 200, "Branch updated successfully.", branch);
});

branchRouter.put("/:id/areas", withTenant("branches:manage"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const branchId = String(req.params.id);
  const areas = req.body?.areas;
  if (!Array.isArray(areas)) return sendError(req, res, 400, "VALIDATION_ERROR", "Areas must be a list.");
  let result: Awaited<ReturnType<typeof tenantPrisma.branchArea.findMany>> | null;
  try { result = await tenantTransaction(auth.organizationId, async (tx) => {
    const branch = await tx.branch.findFirst({ where: { id: branchId, organizationId: auth.organizationId } });
    if (!branch) return null;
    if (req.recordScope !== "ALL" && branch.managerId !== auth.userId && !(await tx.branchUser.findFirst({ where: { organizationId: auth.organizationId, branchId, userId: auth.userId }, select: { id: true } }))) throw new Error("BRANCH_OUT_OF_SCOPE");
    const keepIds = areas.filter((a) => typeof a?.id === "string").map((a) => a.id as string);
    const removed = await tx.branchArea.findMany({ where: { organizationId: auth.organizationId, branchId, id: { notIn: keepIds }, isActive: true }, select: { id: true } });
    await tx.branchArea.updateMany({ where: { id: { in: removed.map(({ id }) => id) } }, data: { isActive: false } });
    await tx.branchAreaValue.updateMany({ where: { areaId: { in: removed.map(({ id }) => id) }, isActive: true }, data: { isActive: false } });
    for (const item of areas) {
      if (typeof item?.name !== "string" || !item.name.trim()) throw new Error("AREA_NAME_REQUIRED");
      const areaId = typeof item.id === "string" ? item.id : undefined;
      let area;
      if (areaId) {
        const existingArea = await tx.branchArea.findFirst({ where: { id: areaId, organizationId: auth.organizationId, branchId } });
        if (!existingArea) throw new Error("BRANCH_AREA_OUT_OF_SCOPE");
        area = await tx.branchArea.update({ where: { id: areaId }, data: { name: item.name.trim(), normalizedName: normalized(item.name), isActive: true } });
      } else area = await tx.branchArea.create({ data: { organizationId: auth.organizationId, branchId, name: item.name.trim(), normalizedName: normalized(item.name) } });
      await tx.branchAreaValue.updateMany({ where: { organizationId: auth.organizationId, areaId: area.id, isActive: true }, data: { isActive: false } });
      const values = [{ kind: "NAME", value: item.name }, ...(Array.isArray(item.aliases) ? item.aliases.map((value: string) => ({ kind: "ALIAS", value })) : []), ...(Array.isArray(item.pincodes) ? item.pincodes.map((value: string) => ({ kind: "PINCODE", value })) : [])];
      for (const value of values) if (typeof value.value === "string" && value.value.trim()) await tx.branchAreaValue.create({ data: { organizationId: auth.organizationId, areaId: area.id, kind: value.kind, normalizedValue: normalized(value.value), displayValue: value.value.trim() } });
    }
    const updatedAreas = await tx.branchArea.findMany({ where: { organizationId: auth.organizationId, branchId }, include: { values: true } });
    await tx.auditLog.create({ data: { organizationId: auth.organizationId, actorUserId: auth.userId, action: "BRANCH_AREAS_UPDATED", recordType: "Branch", recordId: branchId, metadata: { areaCount: updatedAreas.filter((area) => area.isActive).length } } });
    return updatedAreas;
  }); } catch (error) { if (error instanceof Error && error.message === "BRANCH_OUT_OF_SCOPE") return sendError(req, res, 403, "FORBIDDEN", "This branch is outside your permitted scope."); if (error instanceof Error && error.message === "BRANCH_AREA_OUT_OF_SCOPE") return sendError(req, res, 400, "INVALID_AREA", "Area does not belong to this branch."); throw error; }
  if (!result) return sendError(req, res, 404, "NOT_FOUND", "Branch not found.");
  sendResponse(res, 200, "Branch areas updated successfully.", result);
});

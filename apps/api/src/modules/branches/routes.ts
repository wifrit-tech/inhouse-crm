import { Router } from "express";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { sendError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";

export const branchRouter = Router();
const normalized = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase("en-US");
const actor = (req: AuthRequest) => req.auth!;

branchRouter.get("/reference-data", withTenant("branches:read"), async (_req, res) => {
  const [states, employees] = await Promise.all([
    tenantPrisma.state.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, countryId: true } }),
    tenantPrisma.user.findMany({ where: { status: "ACTIVE", role: { in: ["COUNSELLOR", "CRM_ORGANIZATION_ADMIN", "SALES_MANAGER"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, role: true } }),
  ]);
  sendResponse(res, 200, "Branch reference data retrieved successfully.", { states, employees });
});

branchRouter.get("/", withTenant("branches:read"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const scope = req.recordScope ?? "NONE";
  const user = scope === "ALL" ? null : await tenantPrisma.user.findFirst({ where: { id: auth.userId, organizationId: auth.organizationId }, select: { managedBranches: { where: { isActive: true }, select: { id: true } }, branchLinks: { select: { branchId: true } } } });
  const permittedBranchIds = user ? [...new Set([...user.managedBranches.map((branch) => branch.id), ...user.branchLinks.map((link) => link.branchId)])] : null;
  const branches = await tenantPrisma.branch.findMany({
    where: { organizationId: auth.organizationId, ...(permittedBranchIds ? { id: { in: permittedBranchIds } } : {}) },
    include: { organization: { select: { name: true } }, manager: { select: { id: true, name: true } }, areas: { where: { isActive: true }, include: { values: { where: { isActive: true } } } }, users: { include: { user: { select: { id: true, name: true, role: true, status: true } } } }, _count: { select: { leads: true } } },
    orderBy: { branchNumber: "asc" },
  });
  sendResponse(res, 200, "Branches retrieved successfully.", branches);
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
    const employees = await tx.user.findMany({ where: { organizationId: auth.organizationId, id: { in: userIds as string[] }, status: "ACTIVE", role: { in: ["COUNSELLOR", "CRM_ORGANIZATION_ADMIN", "SALES_MANAGER"] } }, select: { id: true } });
    if (employees.length !== userIds.length) return { invalid: true as const };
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
  const body = req.body as { branchName?: unknown; stateId?: unknown; city?: unknown; address?: unknown; pincode?: unknown; managerId?: unknown };
  if (typeof body.branchName !== "string" || !body.branchName.trim() || typeof body.stateId !== "string") return sendError(req, res, 400, "VALIDATION_ERROR", "Branch name and state are required.");
  const name = body.branchName.trim();
  const existing = await tenantTransaction(auth.organizationId, (tx) => tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Branch" WHERE "organizationId" = ${auth.organizationId} AND lower(btrim("branchName")) = lower(btrim(${name})) LIMIT 1`);
  if (existing.length) return sendError(req, res, 409, "CONFLICT", "A branch with this name already exists.");
  const branch = await tenantTransaction(auth.organizationId, async (tx) => {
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
    const created = await tx.branch.create({ data: { organizationId: auth.organizationId, branchName: name, branchCode: String(branchNumber), branchNumber, stateId: body.stateId as string, city: typeof body.city === "string" ? body.city.trim() : null, address: typeof body.address === "string" ? body.address.trim() : null, pincode: typeof body.pincode === "string" ? body.pincode.trim() : null, managerId: typeof body.managerId === "string" ? body.managerId : null } });
    await tx.auditLog.create({ data: { organizationId: auth.organizationId, actorUserId: auth.userId, action: "BRANCH_CREATED", recordType: "Branch", recordId: created.id, metadata: { branchNumber } } });
    return created;
  });
  sendResponse(res, 201, "Branch created successfully.", branch);
});

branchRouter.put("/:id", withTenant("branches:manage"), async (req, res) => {
  const auth = actor(req as AuthRequest);
  const id = String(req.params.id);
  const body = req.body as { branchName?: unknown; stateId?: unknown; city?: unknown; address?: unknown; pincode?: unknown; managerId?: unknown; isActive?: unknown };
  const current = await tenantPrisma.branch.findFirst({ where: { id, organizationId: auth.organizationId }, include: { leads: { where: { lifecycleStatus: { notIn: ["CONVERTED", "LOST"] } }, select: { id: true } } } });
  if (!current) return sendError(req, res, 404, "NOT_FOUND", "Branch not found.");
  if (req.recordScope !== "ALL" && current.managerId !== auth.userId && !(await tenantPrisma.branchUser.findFirst({ where: { organizationId: auth.organizationId, branchId: id, userId: auth.userId }, select: { id: true } }))) return sendError(req, res, 403, "FORBIDDEN", "This branch is outside your permitted scope.");
  if (body.isActive === false && current.leads.length) return sendError(req, res, 409, "OPEN_LEADS_REQUIRE_REASSIGNMENT", "Reassign open leads before deactivating this branch.");
  const branch = await tenantTransaction(auth.organizationId, async (tx) => {
    if (typeof body.managerId === "string") {
      const manager = await tx.user.findFirst({ where: { id: body.managerId, organizationId: auth.organizationId, status: "ACTIVE", role: { in: ["COUNSELLOR", "CRM_ORGANIZATION_ADMIN", "SALES_MANAGER"] } }, select: { id: true } });
      if (!manager) return null;
    }
    const updated = await tx.branch.update({ where: { id }, data: { ...(typeof body.branchName === "string" ? { branchName: body.branchName.trim() } : {}), ...(typeof body.stateId === "string" ? { stateId: body.stateId } : {}), ...(typeof body.city === "string" ? { city: body.city.trim() } : {}), ...(typeof body.address === "string" ? { address: body.address.trim() } : {}), ...(typeof body.pincode === "string" ? { pincode: body.pincode.trim() } : {}), ...(typeof body.managerId === "string" || body.managerId === null ? { managerId: body.managerId } : {}), ...(typeof body.isActive === "boolean" ? { isActive: body.isActive } : {}) } });
    await tx.auditLog.create({ data: { organizationId: auth.organizationId, actorUserId: auth.userId, action: "BRANCH_UPDATED", recordType: "Branch", recordId: id, metadata: { isActive: updated.isActive } } });
    return updated;
  });
  if (!branch) return sendError(req, res, 400, "INVALID_BRANCH_MANAGER", "Choose an active branch employee in this organization.");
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

import { randomUUID } from "node:crypto";
import {
  CRM_PERMISSIONS,
  CRM_ROLES,
  INTERNAL_CRM_ROLES,
} from "@crm/shared";
import type { Role } from "../../generated/prisma/enums.js";
import { prisma, tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import {
  assertWorkspaceTypeSupported,
  filterPermissionsForWorkspace,
  isPermissionEnabledForWorkspace,
  runWithEnabledPermissions,
  withoutRetiredPermissions,
} from "../../lib/access/permission-modules.js";

export const listRoles = async (
  organizationId: string,
  workspaceType: string | null | undefined,
) => {
  const [roleGrants, customRoles] = await Promise.all([
    tenantPrisma.roleGrant.findMany({
      where: { organizationId },
      orderBy: [{ role: "asc" }, { permission: "asc" }],
    }),
    tenantPrisma.customRole.findMany({
      where: { organizationId },
      include: { grants: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const grouped = new Map<string, Array<{ permission: string; scope: string }>>();
  for (const grant of filterPermissionsForWorkspace(workspaceType, roleGrants)) {
    const current = grouped.get(grant.role) ?? [];
    current.push({ permission: grant.permission, scope: grant.scope });
    grouped.set(grant.role, current);
  }
  const builtInRoles = (
    workspaceType === "INTERNAL"
      ? [...INTERNAL_CRM_ROLES]
      : [...CRM_ROLES]
  ) as Role[];
  const permissions = builtInRoles.map((role) => {
    // Only the organization admin may hold roles:manage.
    const grants = (grouped.get(role) ?? []).filter(
      (grant) =>
        grant.permission !== "roles:manage" ||
        role === "CRM_ORGANIZATION_ADMIN",
    );
    const present = new Set(grants.map((grant) => grant.permission));
    return {
      role,
      permissions: [
        ...grants,
        ...CRM_PERMISSIONS.filter(
          (permission) =>
            isPermissionEnabledForWorkspace(workspaceType, permission) &&
            !(permission === "roles:manage" && role !== "CRM_ORGANIZATION_ADMIN") &&
            !present.has(permission),
        ).map(
          (permission) => ({ permission, scope: "NONE" }),
        ),
      ],
    };
  });
  return {
    permissions,
    customRoles: customRoles.map((role) => ({
      ...role,
      grants: filterPermissionsForWorkspace(workspaceType, role.grants),
    })),
  };
};
export const createRole = (
  organizationId: string,
  input: { name: string; code: string; description?: string | null },
) =>
  tenantPrisma.customRole.create({
    data: {
      id: randomUUID(),
      organizationId,
      name: input.name,
      code: input.code,
      description: input.description ?? null,
    },
  });
export const updateRole = async (
  organizationId: string,
  id: string,
  input: { name?: string; description?: string | null; active?: boolean },
  actorUserId: string,
) => {
  return tenantTransaction(organizationId, async (tx) => {
    const current = await tx.customRole.findFirst({ where: { id, organizationId }, include: { grants: { select: { permission: true, scope: true } } } });
    if (!current) return null;
    if (input.active === false && current.active) {
      const users = await tx.user.findMany({ where: { organizationId, customRoleId: id, permissionMode: "CUSTOM" }, select: { id: true, role: true, customPermissions: { select: { permissionId: true } } } });
      const fallback = new Set((await tx.roleGrant.findMany({ where: { organizationId, role: { in: users.map((user) => user.role) } }, select: { role: true, permission: true } })).map((grant) => `${grant.role}:${grant.permission}`));
      for (const user of users) {
        const removed = user.customPermissions.map(({ permissionId }) => permissionId).filter((permissionId) => !fallback.has(`${user.role}:${permissionId}`));
        if (!removed.length) continue;
        await tx.userPermission.deleteMany({ where: { organizationId, userId: user.id, permissionId: { in: removed } } });
        await tx.auditLog.create({ data: { organizationId, actorUserId, action: "USER_PERMISSIONS_AUTOMATICALLY_REMOVED", recordType: "User", recordId: user.id, metadata: { oldValue: { mode: "CUSTOM", permissions: user.customPermissions.map(({ permissionId }) => permissionId) }, newValue: { mode: "CUSTOM", permissions: user.customPermissions.map(({ permissionId }) => permissionId).filter((permissionId) => !removed.includes(permissionId)) }, departmentRoleId: id } } });
      }
    }
    if (input.active === true && !current.active) {
      const users = await tx.user.findMany({ where: { organizationId, customRoleId: id, permissionMode: "CUSTOM" }, select: { id: true, role: true, customPermissions: { select: { permissionId: true } } } });
      const fallback = await tx.roleGrant.findMany({ where: { organizationId, role: { in: users.map((user) => user.role) } }, select: { role: true, permission: true, scope: true } });
      const fallbackScopes = new Map(fallback.map((grant) => [`${grant.role}:${grant.permission}`, grant.scope]));
      const customScopes = new Map(current.grants.map((grant) => [grant.permission, grant.scope]));
      for (const user of users) {
        const removed = user.customPermissions.map(({ permissionId }) => permissionId).filter((permissionId) => customScopes.get(permissionId) !== fallbackScopes.get(`${user.role}:${permissionId}`));
        if (!removed.length) continue;
        await tx.userPermission.deleteMany({ where: { organizationId, userId: user.id, permissionId: { in: removed } } });
        await tx.auditLog.create({ data: { organizationId, actorUserId, action: "USER_PERMISSIONS_AUTOMATICALLY_REMOVED", recordType: "User", recordId: user.id, metadata: { oldValue: { mode: "CUSTOM", permissions: user.customPermissions.map(({ permissionId }) => permissionId) }, newValue: { mode: "CUSTOM", permissions: user.customPermissions.map(({ permissionId }) => permissionId).filter((permissionId) => !removed.includes(permissionId)) }, departmentCustomRoleId: id, reason: "custom_role_reactivated" } } });
      }
    }
    const updated = await tx.customRole.update({ where: { id }, data: input });
    await tx.auditLog.create({ data: { organizationId, actorUserId, action: "CUSTOM_ROLE_UPDATED", recordType: "CustomRole", recordId: id, metadata: { oldValue: { active: current.active }, newValue: { active: updated.active } } } });
    return updated;
  });
};
export const deleteRole = async (organizationId: string, id: string) => {
  const role = await tenantPrisma.customRole.findFirst({
    where: { id, organizationId },
    select: { id: true },
  });
  if (!role) return false;
  if (await tenantPrisma.user.count({ where: { customRoleId: id } }))
    throw new Error("ROLE_IN_USE");
  await tenantPrisma.customRole.delete({ where: { id } });
  return true;
};
export const replaceGrants = async (
  organizationId: string,
  id: string,
  grants: Array<{
    permission: string;
    scope: "ALL" | "TEAM" | "SELF" | "NONE";
  }>,
  workspaceType: string | null | undefined,
  actorUserId: string,
) => {
  return runWithEnabledPermissions(
    workspaceType,
    grants.map(({ permission }) => permission),
    async () => {
      const role = await tenantPrisma.customRole.findFirst({
        where: { id, organizationId },
        select: { id: true, active: true },
      });
      if (!role) return null;
      return tenantTransaction(organizationId, async (tx) => {
        const oldGrants = await tx.customRoleGrant.findMany({ where: { customRoleId: id }, select: { permission: true, scope: true } });
        const retained = new Set(grants.map(({ permission }) => permission));
        const removed = oldGrants.map(({ permission }) => permission).filter((permission) => !retained.has(permission));
        if (removed.length && role.active) {
          const users = await tx.user.findMany({ where: { organizationId, customRoleId: id, permissionMode: "CUSTOM", customPermissions: { some: { permissionId: { in: removed } } } }, select: { id: true, permissionMode: true, customPermissions: { select: { permissionId: true } } } });
          for (const user of users) {
            const oldValue = user.customPermissions.map(({ permissionId }) => permissionId);
            const newValue = oldValue.filter((permission) => !removed.includes(permission));
            await tx.userPermission.deleteMany({ where: { organizationId, userId: user.id, permissionId: { in: removed } } });
            await tx.auditLog.create({ data: { organizationId, actorUserId, action: "USER_PERMISSIONS_AUTOMATICALLY_REMOVED", recordType: "User", recordId: user.id, metadata: { oldValue: { mode: user.permissionMode, permissions: oldValue }, newValue: { mode: user.permissionMode, permissions: newValue }, departmentCustomRoleId: id, removedPermissions: oldValue.filter((permission) => removed.includes(permission)) } } });
          }
        }
        await tx.customRoleGrant.deleteMany({ where: { customRoleId: id } });
        await tx.customRoleGrant.createMany({
          data: grants.map((grant) => ({
            id: randomUUID(),
            customRoleId: id,
            permission: grant.permission,
            scope: grant.scope,
          })),
        });
        await tx.auditLog.create({ data: { organizationId, actorUserId, action: "CUSTOM_ROLE_GRANTS_CHANGED", recordType: "CustomRole", recordId: id, metadata: { oldValue: oldGrants, newValue: grants } } });
        return tx.customRole.findFirst({
          where: { id, organizationId },
          include: { grants: true },
        });
      });
    });
};
export const replaceRoleGrants = async (
  organizationId: string,
  role: Role,
  grants: Array<{
    permission: string;
    scope: "ALL" | "TEAM" | "SELF" | "NONE";
  }>,
  workspaceType: string | null | undefined,
  actorUserId: string,
) =>
  runWithEnabledPermissions(
    workspaceType,
    grants.map(({ permission }) => permission),
    async () =>
      tenantTransaction(organizationId, async (tx) => {
        const oldGrants = await tx.roleGrant.findMany({ where: { organizationId, role }, select: { permission: true, scope: true } });
        const retained = new Set(grants.map(({ permission }) => permission));
        const removed = oldGrants.map(({ permission }) => permission).filter((permission) => !retained.has(permission));
        if (removed.length) {
          const users = await tx.user.findMany({ where: { organizationId, role, OR: [{ customRole: { is: null } }, { customRole: { is: { active: false } } }], permissionMode: "CUSTOM", customPermissions: { some: { permissionId: { in: removed } } } }, select: { id: true, permissionMode: true, customPermissions: { select: { permissionId: true } } } });
          for (const user of users) {
            const oldValue = user.customPermissions.map(({ permissionId }) => permissionId);
            const newValue = oldValue.filter((permission) => !removed.includes(permission));
            await tx.userPermission.deleteMany({ where: { organizationId, userId: user.id, permissionId: { in: removed } } });
            await tx.auditLog.create({ data: { organizationId, actorUserId, action: "USER_PERMISSIONS_AUTOMATICALLY_REMOVED", recordType: "User", recordId: user.id, metadata: { oldValue: { mode: user.permissionMode, permissions: oldValue }, newValue: { mode: user.permissionMode, permissions: newValue }, departmentRole: role, removedPermissions: oldValue.filter((permission) => removed.includes(permission)) } } });
          }
        }
        await tx.roleGrant.deleteMany({ where: { role } });
        if (grants.length)
          await tx.roleGrant.createMany({
            data: grants.map((grant) => ({
              id: randomUUID(),
              organizationId,
              role,
              permission: grant.permission,
              scope: grant.scope,
            })),
          });
        await tx.auditLog.create({ data: { organizationId, actorUserId, action: "BUILT_IN_ROLE_GRANTS_CHANGED", recordType: "RoleGrant", recordId: role, metadata: { oldValue: oldGrants, newValue: grants } } });
        return { role, grants };
      }),
  );
export const assignRole = async (
  organizationId: string,
  userId: string,
  roleId: string,
  workspaceType: string | null | undefined,
  actorUserId: string,
) => {
  assertWorkspaceTypeSupported(workspaceType);
  return tenantTransaction(organizationId, async (tx) => {
    const role = await tx.customRole.findFirst({
      where: { id: roleId, organizationId, active: true },
      select: { id: true, grants: { select: { permission: true } } },
    });
    if (!role) return null;
    return runWithEnabledPermissions(
      workspaceType,
      withoutRetiredPermissions(role.grants.map(({ permission }) => permission)),
      async () => {
        const user = await tx.user.findFirst({
          where: { id: userId, organizationId },
          select: { id: true, role: true, customRoleId: true, permissionMode: true, customPermissions: { select: { permissionId: true } } },
        });
        if (!user || user.role === "YOUTUBER") return null;
        if (user.role === "CRM_ORGANIZATION_ADMIN") throw new Error("ADMIN_ROLE_ASSIGN_FORBIDDEN");
        await tx.userPermission.deleteMany({ where: { organizationId, userId } });
        const updated = await tx.user.update({
              where: { id: userId },
              data: { customRoleId: roleId, permissionMode: "INHERIT" },
            });
        await tx.auditLog.create({ data: { organizationId, actorUserId, action: "USER_DEPARTMENT_CHANGED", recordType: "User", recordId: userId, metadata: { oldValue: { role: user.role, customRoleId: user.customRoleId, permissionMode: user.permissionMode, permissions: user.customPermissions.map(({ permissionId }) => permissionId) }, newValue: { role: user.role, customRoleId: roleId, permissionMode: "INHERIT", permissions: [] } } } });
        return updated;
      },
    );
  });
};

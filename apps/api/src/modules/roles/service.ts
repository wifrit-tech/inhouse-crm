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
) => {
  const current = await tenantPrisma.customRole.findFirst({
    where: { id, organizationId },
  });
  return current
    ? tenantPrisma.customRole.update({ where: { id }, data: input })
    : null;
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
) => {
  return runWithEnabledPermissions(
    workspaceType,
    grants.map(({ permission }) => permission),
    async () => {
      const role = await tenantPrisma.customRole.findFirst({
        where: { id, organizationId },
        select: { id: true },
      });
      if (!role) return null;
      return tenantTransaction(organizationId, async (tx) => {
        await tx.customRoleGrant.deleteMany({ where: { customRoleId: id } });
        await tx.customRoleGrant.createMany({
          data: grants.map((grant) => ({
            id: randomUUID(),
            customRoleId: id,
            permission: grant.permission,
            scope: grant.scope,
          })),
        });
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
) =>
  runWithEnabledPermissions(
    workspaceType,
    grants.map(({ permission }) => permission),
    async () =>
      tenantTransaction(organizationId, async (tx) => {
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
        return { role, grants };
      }),
  );
export const assignRole = async (
  organizationId: string,
  userId: string,
  roleId: string,
  workspaceType: string | null | undefined,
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
      role.grants.map(({ permission }) => permission),
      async () => {
        const user = await tx.user.findFirst({
          where: { id: userId, organizationId },
          select: { id: true },
        });
        return user
          ? tx.user.update({
              where: { id: userId },
              data: { customRoleId: roleId },
            })
          : null;
      },
    );
  });
};

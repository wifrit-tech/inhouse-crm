import bcrypt from "bcrypt";
import { z } from "zod";
import { ASSIGNABLE_INTERNAL_ROLES, CRM_PERMISSIONS, passwordSchema } from "@crm/shared";
import { istDay, istInstant } from "@crm/shared/ist";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import type { Role } from "../../generated/prisma/enums.js";
import type { PermissionScope } from "../../lib/access/effective-permissions.js";
import { isPermissionEnabledForWorkspace } from "../../lib/access/permission-modules.js";
import { sendAuthEmail } from "../../lib/email.js";
import { canViewPasswords, decryptEmployeePassword, saveEmployeePassword } from "../../lib/employee-password.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { env } from "../../lib/tokens.js";

/** Employee Management. The routes allow INTERNAL workspaces only. */
const HASH_ROUNDS = 12;
const FIRST_NEW_EMPLOYEE_NUMBER = 370;
const DAY_MS = 24 * 60 * 60 * 1000;
const ORG_ADMIN = "CRM_ORGANIZATION_ADMIN";

export type EmployeeActor = { organizationId: string; userId: string; ipAddress?: string; userAgent?: string };

const mobileSchema = z
  .string()
  .trim()
  .max(24)
  .transform((value) => value.replace(/[\s()-]/g, ""))
  .refine((value) => !value || /^(?:\+?91|0)?\d{10}$/.test(value), "Enter a valid 10-digit mobile number")
  .transform((value) => value.slice(-10) || null);

export const managedEmployeesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(200).optional(),
    /** `role:<built-in role>` or `custom:<custom role ID>`. */
    type: z.string().trim().max(150).regex(/^(role|custom):.+$/, "Choose a user type from the list").optional(),
    status: z.enum(["ACTIVE", "INACTIVE", "INVITED"]).optional(),
  })
  .strict();

const nameSchema = z.string().trim().min(1, "Enter the employee's name").max(160);
const designationSchema = z.string().trim().max(120).transform((value) => value || null).nullable().optional();
const branchIdsSchema = z.array(z.string().min(1).max(128)).max(200).transform((ids) => [...new Set(ids)]);
/** The superior. For information only: it gives no access to anyone's leads. */
const managerIdSchema = z.string().min(1).max(128).nullable().optional();

export const createEmployeeSchema = z
  .object({
    name: nameSchema,
    email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address")),
    phone: mobileSchema.refine((value) => value !== null, "Enter a valid 10-digit mobile number"),
    /** `role:<built-in role>` or `custom:<custom role ID>`. */
    department: z.string().trim().max(150).regex(/^(role|custom):.+$/, "Choose a department from the list"),
    branchIds: branchIdsSchema.refine((ids) => ids.length > 0, "Choose at least one branch"),
    password: passwordSchema,
    designation: designationSchema,
    managerId: managerIdSchema,
    /** Everything the employee may do. Permissions of the department that are left out are taken away. */
    permissions: z.array(z.string().min(1).max(128)).max(200).transform((items) => [...new Set(items)]),
  })
  .strict();

export const updateEmployeeSchema = z
  .object({
    name: nameSchema.optional(),
    phone: mobileSchema.nullable().optional(),
    designation: designationSchema,
    managerId: managerIdSchema,
    branchIds: branchIdsSchema.optional(),
  })
  .strict()
  .refine((input) => Object.values(input).some((value) => value !== undefined), "Change at least one detail");

export const employeeStatusSchema = z.object({ status: z.enum(["ACTIVE", "INACTIVE"]) }).strict();
export const employeePasswordSchema = z.object({ password: passwordSchema }).strict();

/** Student and YouTuber accounts and deleted employees are never part of Employee Management. */
const employeeWhere = (organizationId: string) => ({
  organizationId,
  deletedAt: null,
  role: { notIn: ["STUDENT", "YOUTUBER"] as Role[] },
  studentProfile: { is: null },
});

/** Gives a new INTERNAL employee the next ID. Does nothing for students, SAAS users and employees who have one. */
export const ensureEmployeeNumber = async (tx: PrismaClient, organizationId: string, userId: string) => {
  const employee = await tx.user.findFirst({
    where: { ...employeeWhere(organizationId), id: userId, employeeNumber: null, organization: { workspaceType: "INTERNAL" } },
    select: { id: true },
  });
  if (!employee) return;
  const [counter] = await tx.$queryRaw<Array<{ employeeNumber: number }>>`
    INSERT INTO "OrganizationEmployeeNumberCounter" ("organizationId", "nextEmployeeNumber", "updatedAt")
    VALUES (${organizationId}, ${FIRST_NEW_EMPLOYEE_NUMBER + 1}, CURRENT_TIMESTAMP)
    ON CONFLICT ("organizationId") DO UPDATE
    SET "nextEmployeeNumber" = "OrganizationEmployeeNumberCounter"."nextEmployeeNumber" + 1, "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "nextEmployeeNumber" - 1 AS "employeeNumber"
  `;
  await tx.user.updateMany({
    where: { id: userId, organizationId, employeeNumber: null },
    data: { employeeNumber: Number(counter!.employeeNumber) },
  });
};

// ---- Who may manage whom ----

const accessSelect = {
  id: true,
  role: true,
  permissionMode: true,
  customPermissions: { select: { permissionId: true, effect: true } },
  customRole: { select: { id: true, name: true, active: true, grants: { select: { permission: true, scope: true } } } },
} satisfies Prisma.UserSelect;
type Access = Prisma.UserGetPayload<{ select: typeof accessSelect }>;
type RoleGrants = Map<string, PermissionScope>;

const RANK: Record<PermissionScope, number> = { NONE: 0, SELF: 1, TEAM: 2, ALL: 3 };
const INTERNAL_PERMISSIONS = CRM_PERMISSIONS.filter((permission) => isPermissionEnabledForWorkspace("INTERNAL", permission));
/** Managing roles stays with the Organization Admin. */
const GIVABLE_PERMISSIONS: readonly string[] = INTERNAL_PERMISSIONS.filter((permission) => permission !== "roles:manage");

const loadRoleGrants = async (tx: PrismaClient, organizationId: string): Promise<RoleGrants> => {
  const grants = await tx.roleGrant.findMany({ where: { organizationId }, select: { role: true, permission: true, scope: true } });
  return new Map(grants.map(({ role, permission, scope }) => [`${role}:${permission}`, scope]));
};

/** The same answer as getUserEffectivePermissionScope, from data already loaded, so a whole page of employees needs no extra queries. */
const scopeOf = (user: Access, roleGrants: RoleGrants, permission: string): PermissionScope => {
  if (permission === "roles:manage") return user.role === ORG_ADMIN ? "ALL" : "NONE";
  const override = user.customPermissions.find(({ permissionId }) => permissionId === permission);
  if (override) return override.effect === "ALLOW" ? "ALL" : "NONE";
  if (user.permissionMode === "CUSTOM") return "NONE";
  return user.customRole?.active
    ? user.customRole.grants.find((grant) => grant.permission === permission)?.scope ?? "NONE"
    : roleGrants.get(`${user.role}:${permission}`) ?? "NONE";
};

/** Status, password and deletion: never yourself, an Organization Admin, or someone with more access than you. */
const canControl = (actor: Access, target: Access, roleGrants: RoleGrants) =>
  target.id !== actor.id &&
  target.role !== ORG_ADMIN &&
  (actor.role === ORG_ADMIN ||
    INTERNAL_PERMISSIONS.every((permission) => RANK[scopeOf(target, roleGrants, permission)] <= RANK[scopeOf(actor, roleGrants, permission)]));

/** An Organization Admin may also correct the details of any admin, including their own. */
const canEdit = (actor: Access, target: Access, roleGrants: RoleGrants) => actor.role === ORG_ADMIN || canControl(actor, target, roleGrants);

const loadActor = async (tx: PrismaClient, actor: EmployeeActor) => {
  const user = await tx.user.findFirst({ where: { ...employeeWhere(actor.organizationId), id: actor.userId, status: "ACTIVE" }, select: accessSelect });
  if (!user) throw new ApiError(401, "UNAUTHORIZED", "Your session is no longer active. Please sign in again.");
  return user;
};

const writeAudit = (tx: PrismaClient, actor: EmployeeActor, action: string, employeeId: string, metadata?: Prisma.InputJsonObject) =>
  tx.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action,
      recordType: "User",
      recordId: employeeId,
      metadata,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    },
  });

const targetSelect = { ...accessSelect, status: true, passwordHash: true, managerId: true, branchLinks: { select: { branchId: true } } } satisfies Prisma.UserSelect;
type Target = Prisma.UserGetPayload<{ select: typeof targetSelect }>;

/** Locks the employee, checks that the actor may change them, and runs the change in the same transaction. */
const changeEmployee = <T>(
  actor: EmployeeActor,
  employeeId: string,
  allowed: typeof canControl,
  run: (tx: PrismaClient, employee: Target, user: Access) => Promise<T>,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${employeeId} AND "organizationId" = ${actor.organizationId} FOR UPDATE`;
    const [user, employee, roleGrants] = [
      await loadActor(tx, actor),
      await tx.user.findFirst({ where: { ...employeeWhere(actor.organizationId), id: employeeId }, select: targetSelect }),
      await loadRoleGrants(tx, actor.organizationId),
    ];
    if (!employee) throw new ApiError(404, "NOT_FOUND", "Employee not found.");
    if (!allowed(user, employee, roleGrants))
      throw new ApiError(403, "FORBIDDEN", "You cannot change this employee. You cannot change your own account, an Organization Admin, or someone with more access than you.");
    return run(tx, employee, user);
  });

const assertActiveBranches = async (tx: PrismaClient, organizationId: string, ids: string[]) => {
  if (ids.length && (await tx.branch.count({ where: { organizationId, isActive: true, id: { in: ids } } })) !== ids.length)
    throw new ApiError(400, "VALIDATION_ERROR", "Choose active branches from the list.");
};

const assertSuperior = async (tx: PrismaClient, organizationId: string, managerId: string, employeeId?: string) => {
  if (managerId === employeeId || !(await tx.user.findFirst({ where: { ...employeeWhere(organizationId), id: managerId, status: "ACTIVE" }, select: { id: true } })))
    throw new ApiError(400, "VALIDATION_ERROR", "Choose an active employee as the superior.");
};

/** Ends every session and cancels emailed invitation and reset links. */
const signOut = async (tx: PrismaClient, userId: string) => {
  const now = new Date();
  await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
  await tx.authToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
};

// ---- Reading ----

const buildWhere = (organizationId: string, query: z.output<typeof managedEmployeesQuerySchema>): Prisma.UserWhereInput => {
  const filters: Prisma.UserWhereInput[] = [];
  if (query.status) filters.push({ status: query.status === "INACTIVE" ? "DISABLED" : query.status });
  if (query.type) {
    const [kind, value] = [query.type.slice(0, query.type.indexOf(":")), query.type.slice(query.type.indexOf(":") + 1)];
    if (kind === "custom") filters.push({ customRoleId: value, customRole: { is: { active: true } } });
    else {
      const role = [ORG_ADMIN, ...ASSIGNABLE_INTERNAL_ROLES, ...OTHER_STAFF_ROLES].find((item) => item === value);
      if (!role) throw new ApiError(400, "VALIDATION_ERROR", "Choose a user type from the list.");
      // An active custom role is what the employee works as, so they are listed under that instead.
      filters.push({ role: role as Role, OR: [{ customRoleId: null }, { customRole: { is: { active: false } } }] });
    }
  }
  if (query.search) {
    const digits = query.search.replace(/\D/g, "");
    const isNumber = /^[\d\s()+-]+$/.test(query.search);
    filters.push({
      OR: [
        { name: { contains: query.search, mode: "insensitive" } },
        { email: { contains: query.search, mode: "insensitive" } },
        ...(isNumber && digits && digits.length < 10 ? [{ employeeNumber: Number(digits) }] : []),
        ...(isNumber && digits.length > 2 ? [{ phone: { contains: digits.slice(-10) } }] : []),
      ],
    });
  }
  return { ...employeeWhere(organizationId), AND: filters };
};
const OTHER_STAFF_ROLES = ["SALES_MANAGER", "SALES_REPRESENTATIVE", "CRM_ANALYST", "SUPPORT_AGENT"] as const;

export const listManagedEmployees = (actor: EmployeeActor, query: z.output<typeof managedEmployeesQuerySchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const user = await loadActor(tx, actor);
    const roleGrants = await loadRoleGrants(tx, actor.organizationId);
    const where = buildWhere(actor.organizationId, query);
    const total = await tx.user.count({ where });
    const rows = await tx.user.findMany({
      where,
      select: {
        ...accessSelect,
        employeeNumber: true,
        designation: true,
        name: true,
        email: true,
        phone: true,
        status: true,
        manager: { select: { id: true, name: true } },
        branchLinks: { select: { branch: { select: { id: true, branchName: true } } }, orderBy: { branch: { branchName: "asc" } } },
        employeePassword: { select: { passwordCipher: true } },
      },
      orderBy: [{ employeeNumber: { sort: "asc", nulls: "last" } }, { id: "asc" }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    const viewsPasswords = user.role === ORG_ADMIN;
    return {
      items: rows.map((row) => {
        const passwordSaved = row.role !== ORG_ADMIN && !!row.employeePassword && decryptEmployeePassword(row.id, row.employeePassword.passwordCipher) !== null;
        const controls = canControl(user, row, roleGrants);
        return {
          id: row.id,
          employeeNumber: row.employeeNumber,
          designation: row.designation,
          name: row.name,
          email: row.email,
          phone: row.phone,
          role: row.role,
          customRole: row.customRole?.active ? { id: row.customRole.id, name: row.customRole.name } : null,
          status: row.status,
          manager: row.manager,
          branches: row.branchLinks.map(({ branch }) => ({ id: branch.id, name: branch.branchName })),
          canEdit: canEdit(user, row, roleGrants),
          canControl: controls,
          canSendLogin: controls && passwordSaved && row.status === "ACTIVE",
          // The password itself is returned only by revealEmployeePassword.
          ...(viewsPasswords ? { passwordSaved } : {}),
        };
      }),
      meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
    };
  });

export const employeeOptions = (actor: EmployeeActor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const user = await loadActor(tx, actor);
    const roleGrants = await loadRoleGrants(tx, organizationId);
    const used = await tx.user.groupBy({ by: ["role"], where: employeeWhere(organizationId) });
    const customRoles = await tx.customRole.findMany({ where: { organizationId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, grants: { select: { permission: true, scope: true } } } });
    const superiors = await tx.user.findMany({ where: { ...employeeWhere(organizationId), status: "ACTIVE" }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, designation: true } });
    const branches = await tx.branch.findMany({ where: { organizationId, isActive: true }, orderBy: { branchName: "asc" }, select: { id: true, branchName: true } });
    return {
      roles: [...new Set<string>([ORG_ADMIN, ...ASSIGNABLE_INTERNAL_ROLES, ...used.map(({ role }) => role)])],
      customRoles: customRoles.map(({ id, name }) => ({ id, name })),
      /** What each department may do, for the Add Employee form. */
      departments: [
        ...ASSIGNABLE_INTERNAL_ROLES.map((role) => ({ value: `role:${role}`, name: role as string, scopes: departmentScopes(roleGrants, role, null) })),
        ...customRoles.map(({ id, name, grants }) => ({ value: `custom:${id}`, name, scopes: departmentScopes(roleGrants, CUSTOM_ROLE_BASE, grants) })),
      ],
      /** The widest access the signed-in user may give for each permission. */
      permissions: GIVABLE_PERMISSIONS.map((permission) => ({ permission, scope: user.role === ORG_ADMIN ? "ALL" : scopeOf(user, roleGrants, permission) })),
      superiors,
      branches: branches.map(({ id, branchName }) => ({ id, name: branchName })),
      canViewPasswords,
    };
  });

/** The built-in role stored beside a custom role. The custom role's permissions replace it while that role is active. */
const CUSTOM_ROLE_BASE = "SALES_REPRESENTATIVE";

const departmentScopes = (roleGrants: RoleGrants, role: string, customGrants: Array<{ permission: string; scope: PermissionScope }> | null): Record<string, PermissionScope> =>
  Object.fromEntries(
    GIVABLE_PERMISSIONS
      .map((permission) => [permission, (customGrants ? customGrants.find((grant) => grant.permission === permission)?.scope : roleGrants.get(`${role}:${permission}`)) ?? "NONE"] as const)
      .filter(([, scope]) => scope !== "NONE"),
  );

/** Read-only figures. This never signs in as the employee. */
export const employeeSummary = (actor: EmployeeActor, employeeId: string, now = new Date()) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const user = await loadActor(tx, actor);
    const roleGrants = await loadRoleGrants(tx, actor.organizationId);
    const { organizationId } = actor;
    const employee = await tx.user.findFirst({
      where: { ...employeeWhere(organizationId), id: employeeId },
      select: {
        id: true, employeeNumber: true, designation: true, name: true, email: true, phone: true, role: true, status: true, createdAt: true,
        customRole: { select: { name: true, active: true } },
        branchLinks: { select: { branch: { select: { id: true, branchName: true } } }, orderBy: { branch: { branchName: "asc" } } },
      },
    });
    if (!employee) throw new ApiError(404, "NOT_FOUND", "Employee not found.");
    const { branchLinks, customRole, ...details } = employee;
    const profile = {
      ...details,
      customRole: customRole?.active ? { name: customRole.name } : null,
      branches: branchLinks.map(({ branch }) => ({ id: branch.id, name: branch.branchName })),
    };
    // Managing employees does not by itself allow seeing leads.
    if (scopeOf(user, roleGrants, "leads:read") !== "ALL") return { employee: profile, leads: null, followUps: null };

    const leads = await tx.lead.groupBy({ by: ["lifecycleStatus"], where: { organizationId, assignedToId: employeeId, deletedAt: null }, _count: { _all: true } });
    const byStatus = Object.fromEntries(leads.map((row) => [row.lifecycleStatus, row._count._all]));
    const followUps = { organizationId, employeeId, lead: { deletedAt: null } };
    const today = istInstant(istDay(now), "00:00")!;
    const tomorrow = new Date(today.getTime() + DAY_MS);
    return {
      employee: profile,
      leads: { total: leads.reduce((sum, row) => sum + row._count._all, 0), byStatus },
      followUps: {
        pending: await tx.leadFollowUp.count({ where: { ...followUps, status: "PENDING" } }),
        dueToday: await tx.leadFollowUp.count({ where: { ...followUps, status: "PENDING", scheduledAt: { gte: today, lt: tomorrow } } }),
        overdue: await tx.leadFollowUp.count({ where: { ...followUps, status: "PENDING", scheduledAt: { lt: now } } }),
        completed: await tx.leadFollowUp.count({ where: { ...followUps, status: "COMPLETED" } }),
      },
    };
  });

// ---- Changing ----

const loginDetailsMessage = (name: string, email: string, password: string) =>
  `Hello ${name},\n\nYour CRM account is ready.\n\nLogin page: ${env.FRONTEND_URL}/login\nEmail: ${email}\nPassword: ${password}\n\nKeep this email private. Only your Organization Admin can change this password.`;

/** Returns whether the email was accepted. Neither the log nor the audit entry holds the password. */
const sendLoginDetails = async (actor: EmployeeActor, employee: { id: string; name: string; email: string }, password: string): Promise<boolean> => {
  let sent = false;
  try {
    const delivery = await sendAuthEmail(employee.email, "Your CRM login details", loginDetailsMessage(employee.name, employee.email, password));
    sent = delivery.accepted.some((recipient) => String(recipient).toLowerCase() === employee.email.toLowerCase());
  } catch {
    // The mail server's answer is left out on purpose, so nothing from the email can reach the log.
  }
  if (!sent) console.error("Employee login email was not sent", { employeeId: employee.id });
  await tenantTransaction(actor.organizationId, (tx) => writeAudit(tx, actor, sent ? "EMPLOYEE_LOGIN_EMAIL_SENT" : "EMPLOYEE_LOGIN_EMAIL_FAILED", employee.id));
  return sent;
};

/** The account works at once. It is kept when the welcome email cannot be sent. */
export const createEmployee = async (actor: EmployeeActor, input: z.output<typeof createEmployeeSchema>) => {
  const { organizationId } = actor;
  const { department, branchIds, password, permissions, managerId, ...details } = input;
  if (permissions.some((permission) => !GIVABLE_PERMISSIONS.includes(permission)))
    throw new ApiError(400, "VALIDATION_ERROR", "Choose permissions from the list.");
  const passwordHash = await bcrypt.hash(password, HASH_ROUNDS);
  const id = await tenantTransaction(organizationId, async (tx) => {
    const user = await loadActor(tx, actor);
    const roleGrants = await loadRoleGrants(tx, organizationId);
    const value = department.slice(department.indexOf(":") + 1);
    const customRole = department.startsWith("custom:")
      ? await tx.customRole.findFirst({ where: { id: value, organizationId, active: true }, select: accessSelect.customRole.select })
      : null;
    const role = customRole ? CUSTOM_ROLE_BASE : department.startsWith("role:") ? ASSIGNABLE_INTERNAL_ROLES.find((item) => item === value) : undefined;
    if (!role) throw new ApiError(400, "VALIDATION_ERROR", "Choose a department from the list.");

    // Only the differences from the department are stored, as in the Access popup.
    const baseline = departmentScopes(roleGrants, role, customRole?.grants ?? null);
    const overrides = [
      ...Object.keys(baseline).filter((permission) => !permissions.includes(permission)).map((permissionId) => ({ permissionId, effect: "DENY" as const })),
      ...permissions.filter((permission) => !baseline[permission]).map((permissionId) => ({ permissionId, effect: "ALLOW" as const })),
    ];
    if (!canControl(user, { id: "", role, permissionMode: "INHERIT", customRole, customPermissions: overrides }, roleGrants))
      throw new ApiError(403, "FORBIDDEN", "You cannot give more access than you have. Choose fewer permissions or another department.");
    await assertActiveBranches(tx, organizationId, branchIds);
    if (managerId) await assertSuperior(tx, organizationId, managerId);

    const employee = await tx.user
      .create({
        data: {
          ...details, organizationId, role, customRoleId: customRole?.id ?? null, managerId: managerId ?? null,
          status: "ACTIVE", passwordHash, passwordSetAt: new Date(), mustChangePassword: false,
        },
        select: { id: true },
      })
      .catch((error: unknown) => {
        if ((error as { code?: string }).code === "P2002")
          throw new ApiError(409, "EMAIL_IN_USE", "This email already belongs to another account. Use a different email.");
        throw error;
      });
    await tx.branchUser.createMany({ data: branchIds.map((branchId) => ({ organizationId, branchId, userId: employee.id })) });
    if (overrides.length)
      await tx.userPermission.createMany({ data: overrides.map((override) => ({ ...override, organizationId, userId: employee.id, grantedBy: actor.userId })) });
    await ensureEmployeeNumber(tx, organizationId, employee.id);
    await saveEmployeePassword(tx, organizationId, employee.id, password);
    await writeAudit(tx, actor, "EMPLOYEE_CREATED", employee.id, { department, branchIds, managerId: managerId ?? null, permissionChanges: overrides });
    return employee.id;
  });
  return { id, emailSent: await sendLoginDetails(actor, { id, name: details.name, email: details.email }, password) };
};

/** Emails the saved password again. It is never returned to the caller. */
export const resendLoginDetails = async (actor: EmployeeActor, employeeId: string) => {
  const { password, ...employee } = await changeEmployee(actor, employeeId, canControl, async (tx, { status }) => {
    if (status !== "ACTIVE") throw new ApiError(409, "EMPLOYEE_NOT_ACTIVE", "This employee is not active. Activate them first.");
    const row = await tx.user.findFirst({
      where: { id: employeeId, organizationId: actor.organizationId },
      select: { name: true, email: true, employeePassword: { select: { passwordCipher: true } } },
    });
    const saved = row?.employeePassword && decryptEmployeePassword(employeeId, row.employeePassword.passwordCipher);
    if (!row || !saved) throw new ApiError(409, "PASSWORD_NOT_SAVED", "There is no saved password to send. Reset the password first.");
    return { id: employeeId, name: row.name, email: row.email, password: saved };
  });
  if (!(await sendLoginDetails(actor, employee, password)))
    throw new ApiError(502, "EMAIL_NOT_SENT", "The email could not be sent. Check the email address, then try again.");
};

export const updateEmployee = (actor: EmployeeActor, employeeId: string, input: z.output<typeof updateEmployeeSchema>) =>
  changeEmployee(actor, employeeId, canEdit, async (tx, employee) => {
    const { organizationId } = actor;
    const { branchIds, ...details } = input;
    // A superior chosen earlier may have been deactivated since, so only a new one is checked.
    if (details.managerId && details.managerId !== employee.managerId) await assertSuperior(tx, organizationId, details.managerId, employeeId);
    await tx.user.update({ where: { id: employeeId }, data: details });
    let branches: Prisma.InputJsonObject = {};
    if (branchIds) {
      const current = employee.branchLinks.map(({ branchId }) => branchId);
      const added = branchIds.filter((id) => !current.includes(id));
      const removed = current.filter((id) => !branchIds.includes(id));
      // A branch the employee already has may have been deactivated since, so only new ones are checked.
      await assertActiveBranches(tx, organizationId, added);
      if (removed.length) await tx.branchUser.deleteMany({ where: { organizationId, userId: employeeId, branchId: { in: removed } } });
      if (added.length) await tx.branchUser.createMany({ data: added.map((branchId) => ({ organizationId, branchId, userId: employeeId })) });
      branches = { branchesAdded: added, branchesRemoved: removed };
    }
    await writeAudit(tx, actor, "EMPLOYEE_UPDATED", employeeId, { fields: Object.keys(details), ...branches });
  });

export const setEmployeeStatus = (actor: EmployeeActor, employeeId: string, status: "ACTIVE" | "INACTIVE") =>
  changeEmployee(actor, employeeId, canControl, async (tx, employee) => {
    const next = status === "ACTIVE" ? "ACTIVE" : "DISABLED";
    if (employee.status === next) return;
    if (next === "ACTIVE" && employee.status === "INVITED")
      throw new ApiError(409, "INVITATION_PENDING", "This employee has no password yet. Use Reset Password, which also activates them.");
    if (next === "ACTIVE" && !employee.passwordHash)
      throw new ApiError(409, "PASSWORD_REQUIRED", "This employee has no password yet. Use Reset Password first, then activate them.");
    await tx.user.update({ where: { id: employeeId }, data: { status: next } });
    if (next === "DISABLED") await signOut(tx, employeeId);
    await writeAudit(tx, actor, next === "ACTIVE" ? "EMPLOYEE_ACTIVATED" : "EMPLOYEE_DEACTIVATED", employeeId);
  });

/** Someone invited earlier has no password yet, so giving them one also activates them and cancels the invitation. */
export const resetEmployeePassword = async (actor: EmployeeActor, employeeId: string, password: string) => {
  const passwordHash = await bcrypt.hash(password, HASH_ROUNDS);
  await changeEmployee(actor, employeeId, canControl, async (tx, employee) => {
    const activated = employee.status === "INVITED";
    await tx.user.update({
      where: { id: employeeId },
      data: { passwordHash, passwordSetAt: new Date(), mustChangePassword: false, ...(activated ? { status: "ACTIVE" as const } : {}) },
    });
    await saveEmployeePassword(tx, actor.organizationId, employeeId, password);
    await signOut(tx, employeeId);
    await writeAudit(tx, actor, "EMPLOYEE_PASSWORD_RESET", employeeId, activated ? { activated } : undefined);
  });
};

/** For the Organization Admin only. Every view is written to the audit log in the same transaction. */
export const revealEmployeePassword = (actor: EmployeeActor, employeeId: string) =>
  changeEmployee(actor, employeeId, (user, employee, roleGrants) => user.role === ORG_ADMIN && canControl(user, employee, roleGrants), async (tx) => {
    const saved = await tx.employeePassword.findFirst({ where: { userId: employeeId, organizationId: actor.organizationId }, select: { passwordCipher: true } });
    const password = saved && decryptEmployeePassword(employeeId, saved.passwordCipher);
    if (!password) throw new ApiError(409, "PASSWORD_NOT_SAVED", "This password cannot be viewed. Reset it to view the new one.");
    await writeAudit(tx, actor, "EMPLOYEE_PASSWORD_VIEWED", employeeId);
    return password;
  });

/** Hides the employee and ends their access. Their leads, history and employee ID stay. */
export const deleteEmployee = (actor: EmployeeActor, employeeId: string) =>
  changeEmployee(actor, employeeId, canControl, async (tx) => {
    await tx.user.update({ where: { id: employeeId }, data: { status: "DISABLED", deletedAt: new Date() } });
    await tx.employeePassword.deleteMany({ where: { userId: employeeId, organizationId: actor.organizationId } });
    await tx.branchUser.deleteMany({ where: { userId: employeeId, organizationId: actor.organizationId } });
    await signOut(tx, employeeId);
    await writeAudit(tx, actor, "EMPLOYEE_DELETED", employeeId);
  });

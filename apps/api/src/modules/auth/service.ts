import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Role } from "../../generated/prisma/enums.js";
import { prisma, runWithTenant, tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import {
  accessToken,
  newRefreshToken,
  refreshExpiresAt,
  tokenHash,
  verifyChallenge,
  env,
} from "../../lib/tokens.js";
import {
  decryptSecret,
  encryptSecret,
  recoveryCode,
  recoveryHash,
  verifyTotp,
} from "../../lib/mfa.js";
import { writeAudit } from "../../lib/audit.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { sendAuthEmail, sendNotificationBestEffort } from "../../lib/email.js";
import { notifyCounsellorOfStudentLogin } from "../notifications/service.js";
import { saveEmployeePassword } from "../../lib/employee-password.js";
import { ensureEmployeeNumber } from "../employees/manage-service.js";
export const HASH_ROUNDS = 12;
const TEMPORARY_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  "not-a-real-user-password",
  HASH_ROUNDS,
);
export type RequestMeta = {
  ipAddress?: string;
  userAgent?: string;
  actorUserId?: string;
};
const issueSession = async (
  user: { id: string; organizationId: string; role: string },
  meta: RequestMeta,
  familyId = randomUUID(),
) => {
  const raw = newRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: tokenHash(raw),
      familyId,
      expiresAt: refreshExpiresAt(),
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    },
  });
  return {
    accessToken: accessToken({
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
      sessionId: familyId,
    }),
    refreshToken: raw,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  };
};

const responseRole = (role: string) =>
  role === "CRM_ORGANIZATION_ADMIN" ? "organization_admin" : role.toLowerCase();

const organizationForAuth = async (
  userId: string | null,
  email: string | null,
) => {
  const rows = await prisma.$queryRaw<Array<{ organizationId: string }>>`
    SELECT public.crm_auth_user_organization(${userId}, ${email}) AS "organizationId"
  `;
  return rows[0]?.organizationId;
};

const findUserByEmailForAuth = async (email: string) => {
  const organizationId = await organizationForAuth(null, email);
  if (!organizationId) return null;
  return tenantTransaction(organizationId, (tx) =>
    tx.user.findUnique({
      where: { email },
      include: {
        organization: { select: { status: true, workspaceType: true } },
        customRole: { select: { id: true, name: true, code: true, active: true } },
        studentProfile: { select: { id: true } },
      },
    }),
  );
};

const findUserByIdForAuth = async (userId: string) => {
  const organizationId = await organizationForAuth(userId, null);
  if (!organizationId) return null;
  return tenantTransaction(organizationId, (tx) =>
    tx.user.findUnique({
      where: { id: userId },
      include: {
        organization: { select: { workspaceType: true } },
        customRole: { select: { id: true, name: true, code: true, active: true } },
        studentProfile: { select: { id: true } },
      },
    }),
  );
};

/** Passwords of INTERNAL employees are set in Employee Management only. Organization Admins, students and YouTubers keep their own. */
const isPasswordSetByAdmin = (user: { role: string; studentProfile: { id: string } | null; organization: { workspaceType: string | null } }) =>
  user.organization.workspaceType === "INTERNAL" &&
  user.role !== "CRM_ORGANIZATION_ADMIN" &&
  user.role !== "STUDENT" &&
  user.role !== "YOUTUBER" &&
  !user.studentProfile;

const findUserWithOrganizationForAuth = async (userId: string) => {
  const organizationId = await organizationForAuth(userId, null);
  if (!organizationId) return null;
  return tenantTransaction(organizationId, (tx) =>
    tx.user.findUnique({
      where: { id: userId },
      include: {
        organization: { select: { status: true } },
        customRole: { select: { id: true, name: true, code: true, active: true } },
      },
    }),
  );
};

export async function login(
  email: string,
  password: string,
  meta: RequestMeta,
) {
  const user = await findUserByEmailForAuth(email);
  const passwordOk = await bcrypt.compare(
    password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );
  if (
    !user ||
    user.status !== "ACTIVE" ||
    !user.passwordHash ||
    user.organization.status !== "ACTIVE"
  )
    throw new Error("USER_NOT_FOUND");
  if (!passwordOk) throw new Error("INVALID_PASSWORD");

  // A user linked to a student profile is always a student account, never
  // staff, even if it was created with a staff role earlier.
  if (user.studentProfile && (user.role !== "STUDENT" || user.customRoleId)) {
    await tenantTransaction(user.organizationId, async (tx) => {
      const previous = await tx.user.findFirst({ where: { id: user.id, organizationId: user.organizationId }, select: { role: true, customRoleId: true, permissionMode: true, customPermissions: { select: { permissionId: true } } } });
      if (!previous) return;
      await tx.userPermission.deleteMany({ where: { organizationId: user.organizationId, userId: user.id } });
      await tx.user.update({ where: { id: user.id }, data: { role: "STUDENT", customRoleId: null, permissionMode: "INHERIT" } });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorUserId: user.id, action: "USER_DEPARTMENT_CHANGED", recordType: "User", recordId: user.id, metadata: { oldValue: { role: previous.role, customRoleId: previous.customRoleId, permissionMode: previous.permissionMode, permissions: previous.customPermissions.map(({ permissionId }) => permissionId) }, newValue: { role: "STUDENT", customRoleId: null, permissionMode: "INHERIT", permissions: [] }, reason: "student_profile_normalization" } } });
    });
    user.role = "STUDENT";
    user.customRoleId = null;
  }

  // The 72-hour limit is for SAAS accounts only. In INTERNAL workspaces a password
  // set by the counsellor keeps working until the student chooses to change it.
  const mustChange =
    user.mustChangePassword && user.organization.workspaceType !== "INTERNAL";
  const passwordAge = mustChange && user.passwordSetAt
    ? new Date().getTime() - user.passwordSetAt.getTime()
    : Infinity;

  if (mustChange && passwordAge > TEMPORARY_PASSWORD_TTL_MS) {
    // Password expired (72 hours since counsellor-set temporary password); force reset
    throw new Error("PASSWORD_EXPIRED: Temporary password has expired. Please set a new password.");
  }

  const factor = await prisma.mfaFactor.findUnique({
    where: { userId: user.id },
  });
  if (factor?.confirmedAt)
    return { mfaRequired: true as const, userId: user.id };
  const session = await issueSession(user, meta);
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: user.id,
    action: "auth.login",
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  if (user.role === "STUDENT")
    await notifyCounsellorOfStudentLogin(user.organizationId, user.id);
  await sendNotificationBestEffort(
    user.email,
    "New Organization Login Detected",
    `Hello ${user.name},\n\nA login to your CRM organization account was detected on ${new Date().toISOString()}.\nIP address: ${meta.ipAddress ?? "Unavailable"}\nBrowser/device: ${meta.userAgent ?? "Unavailable"}\n\nIf you did not perform this login, contact your organization administrator.`,
  );
  return {
    ...session,
    mfaRequired: false as const,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: responseRole(user.role),
      ...(user.organization.workspaceType === "INTERNAL" && user.role === "STUDENT"
        ? { studentPortal: true }
        : {}),
      customRole: user.customRole?.active
        ? { id: user.customRole.id, name: user.customRole.name, code: user.customRole.code }
        : null,
    },
  };
}

export async function verifyMfa(
  challenge: string,
  code: string,
  meta: RequestMeta,
) {
  const claims = verifyChallenge(challenge);
  if (claims.purpose !== "mfa") throw new Error("INVALID_MFA_CHALLENGE");
  const user = await findUserByIdForAuth(claims.userId);
  const factor = await prisma.mfaFactor.findUnique({
    where: { userId: claims.userId },
  });
  if (!user || user.status !== "ACTIVE" || !factor?.confirmedAt)
    throw new Error("INVALID_MFA_CHALLENGE");
  let accepted = verifyTotp(decryptSecret(factor.secretCipher), code);
  if (!accepted) {
    const recovery = await prisma.mfaRecoveryCode.findFirst({
      where: { userId: user.id, usedAt: null, codeHash: recoveryHash(code) },
    });
    if (recovery)
      accepted =
        (
          await prisma.mfaRecoveryCode.updateMany({
            where: { id: recovery.id, usedAt: null },
            data: { usedAt: new Date() },
          })
        ).count === 1;
  }
  if (!accepted) throw new Error("INVALID_MFA_CODE");
  const session = await issueSession(user, meta);
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: user.id,
    action: "auth.mfa_login",
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  if (user.role === "STUDENT")
    await notifyCounsellorOfStudentLogin(user.organizationId, user.id);
  await sendNotificationBestEffort(
    user.email,
    "New Organization Login Detected",
    `Hello ${user.name},\n\nA login to your CRM organization account was detected on ${new Date().toISOString()}.\nIP address: ${meta.ipAddress ?? "Unavailable"}\nBrowser/device: ${meta.userAgent ?? "Unavailable"}\n\nIf you did not perform this login, contact your organization administrator.`,
  );
  return {
    ...session,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: responseRole(user.role),
      ...(user.organization.workspaceType === "INTERNAL" && user.role === "STUDENT"
        ? { studentPortal: true }
        : {}),
      customRole: user.customRole?.active
        ? { id: user.customRole.id, name: user.customRole.name, code: user.customRole.code }
        : null,
    },
  };
}

/** For students and the Organization Admin of an INTERNAL workspace. */
export async function changeOwnPassword(
  userId: string,
  organizationId: string,
  currentPassword: string,
  newPassword: string,
  meta: RequestMeta,
) {
  return runWithTenant(organizationId, async () => {
    const user = await tenantPrisma.user.findFirst({
      where: { id: userId, organizationId, status: "ACTIVE" },
      select: {
        role: true,
        passwordHash: true,
        studentProfile: { select: { id: true } },
        organization: { select: { workspaceType: true } },
      },
    });
    const isStudent = user?.role === "STUDENT" && !!user.studentProfile;
    if (!user || user.organization.workspaceType !== "INTERNAL" || !(isStudent || user.role === "CRM_ORGANIZATION_ADMIN"))
      throw new Error("FORBIDDEN");
    if (!user.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash)))
      throw new Error("INVALID_PASSWORD");
    const passwordHash = await bcrypt.hash(newPassword, HASH_ROUNDS);
    await tenantTransaction(organizationId, async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, passwordSetAt: new Date(), mustChangePassword: false },
      });
      await tx.studentTemporaryPassword.deleteMany({ where: { userId, organizationId } });
    });
    await writeAudit({
      organizationId,
      actorUserId: userId,
      action: isStudent ? "auth.student_password_changed" : "auth.password_changed",
      recordType: "User",
      recordId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return { success: true };
  });
}

export async function rotate(raw: string | undefined, meta: RequestMeta) {
  if (!raw) throw new Error("INVALID_REFRESH_TOKEN");
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash: tokenHash(raw) },
  });
  if (!row) throw new Error("INVALID_REFRESH_TOKEN");
  const user = await findUserWithOrganizationForAuth(row.userId);
  if (!user) throw new Error("INVALID_REFRESH_TOKEN");
  if (row.revokedAt || row.expiresAt <= new Date()) {
    await prisma.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new Error("INVALID_REFRESH_TOKEN");
  }
  if (user.status !== "ACTIVE" || user.organization.status !== "ACTIVE") {
    await prisma.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new Error("INVALID_REFRESH_TOKEN");
  }
  const nextRaw = newRefreshToken();
  const nextId = randomUUID();
  const rotated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date(), replacedBy: nextId },
    });
    if (claimed.count !== 1) return false;
    await tx.refreshToken.create({
      data: {
        id: nextId,
        userId: row.userId,
        tokenHash: tokenHash(nextRaw),
        familyId: row.familyId,
        expiresAt: refreshExpiresAt(),
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
      },
    });
    return true;
  });
  if (!rotated) {
    await prisma.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new Error("INVALID_REFRESH_TOKEN");
  }
  return {
    accessToken: accessToken({
      userId: user.id,
      organizationId: user.organizationId,
      role: user.role,
      sessionId: row.familyId,
    }),
    refreshToken: nextRaw,
  };
}

export async function logout(raw?: string) {
  if (!raw) return;
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash: tokenHash(raw) },
  });
  if (!row) return;
  const user = await findUserByIdForAuth(row.userId);
  if (!user) return;
  await prisma.refreshToken.updateMany({
    where: { familyId: row.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: row.userId,
    action: "auth.logout",
    ipAddress: row.ipAddress ?? undefined,
    userAgent: row.userAgent ?? undefined,
  });
}

export async function revokeAllSessions(userId: string) {
  const user = await tenantPrisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { organizationId: true },
  });
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: userId,
    action: "auth.sessions_revoked",
    recordType: "User",
    recordId: userId,
  });
}

export async function revokeSession(userId: string, familyId: string) {
  const family = await prisma.refreshToken.findFirst({
    where: { userId, familyId },
    select: { id: true },
  });
  if (!family) return false;
  await prisma.refreshToken.updateMany({
    where: { userId, familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  const user = await tenantPrisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { organizationId: true },
  });
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: userId,
    action: "auth.session_revoked",
    recordType: "Session",
    recordId: familyId,
  });
  return true;
}

export async function invite(
  organizationId: string,
  email: string,
  role: Role | undefined,
  meta: RequestMeta,
  customRoleId?: string,
) {
  const normalized = email.trim().toLowerCase();
  // INTERNAL employees are added with a password in Employee Management, never by invitation.
  const organization = await tenantTransaction(organizationId, (tx) =>
    tx.organization.findUnique({ where: { id: organizationId }, select: { workspaceType: true } }));
  if (organization?.workspaceType === "INTERNAL") throw new Error("INVITATIONS_NOT_USED");
  let user = await tenantPrisma.user.findUnique({
    where: { email: normalized },
  });
  if (user && user.organizationId !== organizationId)
    throw new Error("EMAIL_IN_USE");
  // A YouTuber login must never turn into a staff account.
  if (user?.status === "ACTIVE" || user?.role === "YOUTUBER") throw new Error("USER_EXISTS");
  if (customRoleId) {
    const customRole = await tenantPrisma.customRole.findFirst({
      where: { id: customRoleId, organizationId, active: true },
    });
    if (!customRole) throw new Error("INVALID_ROLE");
  }
  if (!user)
    user = await tenantPrisma.user.create({
      data: {
        organizationId,
        email: normalized,
        name: normalized.split("@")[0]!,
        role: role ?? "SALES_REPRESENTATIVE",
        customRoleId,
        status: "INVITED",
      },
    });
  else
    user = await tenantPrisma.user.update({
      where: { id: user.id },
      data: {
        ...(role ? { role } : {}),
        ...(customRoleId ? { customRoleId } : {}),
        status: "INVITED",
      },
    });
  await sendInvitation(organizationId, user, meta, { role });
  return { userId: user.id };
}

/** Emails a link to create a password. Any earlier invitation link stops working. */
export async function sendInvitation(
  organizationId: string,
  user: { id: string; email: string; name: string },
  meta: RequestMeta,
  metadata: Record<string, unknown>,
) {
  const raw = newRefreshToken();
  await prisma.$transaction(async (tx) => {
    await tx.authToken.updateMany({
      where: { userId: user.id, type: "INVITATION", usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.authToken.create({
      data: {
        userId: user.id,
        type: "INVITATION",
        tokenHash: tokenHash(raw),
        expiresAt: new Date(Date.now() + 7 * 86400_000),
      },
    });
  });
  await writeAudit({
    organizationId,
    actorUserId: meta.actorUserId,
    action: "user.invited",
    recordType: "User",
    recordId: user.id,
    metadata,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  const url = `${env.FRONTEND_URL}/accept-invite?token=${encodeURIComponent(raw)}`;
  await sendNotificationBestEffort(
    user.email,
    "Your CRM invitation",
    `Hello ${user.name},\n\nYou are invited to join your CRM organization. Accept the invitation and create your password here:\n${url}\n\nThis invitation expires in 7 days.`,
  );
}

/** Checks an emailed link without using it up, so opening the link twice still works. */
export async function isEmailLinkUsable(raw: string, type: "INVITATION" | "PASSWORD_RESET") {
  const token = await prisma.authToken.findUnique({ where: { tokenHash: tokenHash(raw) } });
  if (!token || token.type !== type || token.usedAt || token.expiresAt <= new Date()) return false;
  if (type === "PASSWORD_RESET") {
    const account = await findUserByIdForAuth(token.userId);
    return account?.status === "ACTIVE" && !isPasswordSetByAdmin(account);
  }
  const user = await findUserWithOrganizationForAuth(token.userId);
  return user?.status === "INVITED" && user.organization.status === "ACTIVE";
}

export async function acceptInvite(
  raw: string,
  password: string,
  meta: RequestMeta,
) {
  const token = await prisma.authToken.findUnique({
    where: { tokenHash: tokenHash(raw) },
  });
  const user = token
    ? await findUserWithOrganizationForAuth(token.userId)
    : null;
  if (
    !token ||
    !user ||
    token.type !== "INVITATION" ||
    token.usedAt ||
    token.expiresAt <= new Date() ||
    user.status !== "INVITED" ||
    user.organization.status !== "ACTIVE"
  )
    throw new Error("INVALID_LINK");
  const passwordHash = await bcrypt.hash(password, HASH_ROUNDS);
  await tenantTransaction(user.organizationId, async (tx) => {
    const used = await tx.authToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw new Error("INVALID_LINK");
    await tx.user.update({
      where: { id: token.userId, organizationId: user.organizationId },
      data: {
        passwordHash,
        status: "ACTIVE",
        mustChangePassword: false,
        passwordSetAt: new Date(),
      },
    });
    await ensureEmployeeNumber(tx, user.organizationId, token.userId);
    await saveEmployeePassword(tx, user.organizationId, token.userId, password);
  });
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: token.userId,
    action: "auth.invite_accepted",
    recordType: "User",
    recordId: token.userId,
  });
  const session = await issueSession(user, meta);
  return {
    ...session,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: responseRole(user.role),
      customRole: user.customRole?.active
        ? { id: user.customRole.id, name: user.customRole.name, code: user.customRole.code }
        : null,
    },
  };
}

export async function requestPasswordReset(email: string) {
  const user = await findUserByEmailForAuth(email);
  if (!user || user.status !== "ACTIVE") return;
  if (isPasswordSetByAdmin(user)) {
    await sendNotificationBestEffort(
      user.email,
      "Your CRM password",
      `Hello ${user.name},\n\nA new password was requested for your CRM account. Only your Organization Admin can reset it, so please ask them for a new password.\n\nIf you did not request this, you can ignore this email.`,
    );
    return;
  }
  const raw = newRefreshToken();
  await prisma.$transaction(async (tx) => {
    await tx.authToken.updateMany({
      where: { userId: user.id, type: "PASSWORD_RESET", usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.authToken.create({
      data: {
        userId: user.id,
        type: "PASSWORD_RESET",
        tokenHash: tokenHash(raw),
        expiresAt: new Date(Date.now() + 30 * 60_000),
      },
    });
  });
  const url = `${env.FRONTEND_URL}/reset-password?token=${encodeURIComponent(raw)}`;
  await sendNotificationBestEffort(
    user.email,
    "Reset your CRM password",
    `Reset your password: ${url}`,
  );
}

export async function resetPassword(raw: string, password: string) {
  const token = await prisma.authToken.findUnique({
    where: { tokenHash: tokenHash(raw) },
  });
  const user = token ? await findUserByIdForAuth(token.userId) : null;
  if (
    !token ||
    !user ||
    token.type !== "PASSWORD_RESET" ||
    token.usedAt ||
    token.expiresAt <= new Date() ||
    user.status !== "ACTIVE" ||
    isPasswordSetByAdmin(user)
  )
    throw new Error("INVALID_LINK");
  const passwordHash = await bcrypt.hash(password, HASH_ROUNDS);
  await tenantTransaction(user.organizationId, async (tx) => {
    const used = await tx.authToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw new Error("INVALID_LINK");
    await tx.user.update({
      where: { id: token.userId, organizationId: user.organizationId },
      data: {
        passwordHash,
        // The student has now chosen their own password, so the temporary one is over.
        ...(user.role === "STUDENT" ? { passwordSetAt: new Date(), mustChangePassword: false } : {}),
      },
    });
    await tx.studentTemporaryPassword.deleteMany({
      where: { userId: token.userId, organizationId: user.organizationId },
    });
    await tx.refreshToken.updateMany({
      where: { userId: token.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.authToken.updateMany({
      where: { userId: token.userId, type: "PASSWORD_RESET", usedAt: null },
      data: { usedAt: new Date() },
    });
  });
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: token.userId,
    action: "auth.password_reset",
    recordType: "User",
    recordId: token.userId,
  });
}

export async function startMfa(userId: string) {
  const { newTotpSecret, encryptSecret, totpUri } =
    await import("../../lib/mfa.js");
  const user = await tenantPrisma.user.findUniqueOrThrow({
    where: { id: userId },
  });
  const existing = await prisma.mfaFactor.findUnique({ where: { userId } });
  if (existing?.confirmedAt) throw new Error("MFA_ALREADY_ENABLED");
  const secret = newTotpSecret();
  await prisma.mfaFactor.upsert({
    where: { userId },
    update: { secretCipher: encryptSecret(secret), confirmedAt: null },
    create: { userId, secretCipher: encryptSecret(secret) },
  });
  return { secret, uri: totpUri(user.email, secret) };
}

export async function confirmMfa(userId: string, code: string) {
  const factor = await prisma.mfaFactor.findUnique({ where: { userId } });
  if (
    !factor ||
    factor.confirmedAt ||
    !verifyTotp(decryptSecret(factor.secretCipher), code)
  )
    throw new Error("INVALID_MFA_CODE");
  const codes = Array.from({ length: 10 }, recoveryCode);
  await prisma.$transaction(async (tx) => {
    const confirmed = await tx.mfaFactor.updateMany({
      where: { userId, confirmedAt: null },
      data: { confirmedAt: new Date() },
    });
    if (confirmed.count !== 1) throw new Error("MFA_ALREADY_ENABLED");
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.mfaRecoveryCode.createMany({
      data: codes.map((code) => ({ userId, codeHash: recoveryHash(code) })),
    });
  });
  const user = await tenantPrisma.user.findUniqueOrThrow({
    where: { id: userId },
  });
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: userId,
    action: "auth.mfa_enabled",
    recordType: "User",
    recordId: userId,
  });
  return codes;
}

export async function mfaStatus(userId: string) {
  const factor = await prisma.mfaFactor.findUnique({ where: { userId } });
  return { enabled: Boolean(factor?.confirmedAt) };
}

const NOT_ASSIGNED = "FORBIDDEN: You are not assigned to this student's lead";

const findLeadForStudentLogin = async (
  tx: Parameters<Parameters<typeof tenantTransaction>[1]>[0],
  leadId: string,
  organizationId: string,
  actorUserId: string,
) => {
  const lead = await tx.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: {
      id: true,
      assignedToId: true,
      email: true,
      name: true,
      organization: { select: { status: true, workspaceType: true } },
    },
  });
  if (!lead || lead.organization.status !== "ACTIVE") throw new Error("USER_NOT_FOUND");
  const actor = await tx.user.findFirst({
    where: { id: actorUserId, organizationId, status: "ACTIVE" },
    select: { role: true },
  });
  if (!actor) throw new Error(NOT_ASSIGNED);
  return { lead, actor, assigned: lead.assignedToId === actorUserId };
};

const studentLoginMessage = (loginId: string, password: string) =>
  `Your student portal account is ready.\n\nPortal login link: ${env.FRONTEND_URL}/student-portal\nLogin ID: ${loginId}\nPassword: ${password}\n\nYou can change this password at any time from your Dashboard.`;

const sendStudentLoginEmail = async (loginId: string, password: string) => {
  const delivery = await sendAuthEmail(loginId, "Student portal login details", studentLoginMessage(loginId, password));
  const accepted = delivery.accepted.some((recipient) => recipient.toLowerCase() === loginId.toLowerCase());
  if (!accepted) throw new Error("SMTP did not accept the student's email address.");
};

export async function setPassword(
  leadId: string,
  newPassword: string,
  meta: RequestMeta,
  actorUserId: string,
  actorOrganizationId: string,
  sendByEmail = false,
) {
  return runWithTenant(actorOrganizationId, async () => {
    const passwordHash = await bcrypt.hash(newPassword, HASH_ROUNDS);
    const resolved = await tenantTransaction(actorOrganizationId, async (tx) => {
      const { lead, actor, assigned } = await findLeadForStudentLogin(tx, leadId, actorOrganizationId, actorUserId);

      const studentsScope = lead.organization.workspaceType !== "INTERNAL"
        ? await getUserEffectivePermissionScope(
            tx as unknown as import("../../generated/prisma/client.js").PrismaClient,
            actorOrganizationId,
            actorUserId,
            "students:write",
          )
        : "NONE";
      const canManageStudents =
        studentsScope !== "NONE";
      if (
        lead.organization.workspaceType === "INTERNAL"
          ? actor.role !== "COUNSELLOR" || !assigned
          : !assigned && !canManageStudents
      ) throw new Error(NOT_ASSIGNED);

      const student = await tx.student.findFirst({
        where: { leadId, organizationId: actorOrganizationId, cancelledAt: null },
        select: { id: true, userId: true, email: true, fullName: true },
      });
      if (!student) throw new Error("USER_NOT_FOUND");

      const email = (student.email?.trim() || lead.email?.trim() || "").toLowerCase();
      const validEmail = z.string().email().safeParse(email);
      if (!validEmail.success) throw new Error("The student's email address is invalid.");

      let studentUser = student.userId
        ? await tx.user.findFirst({
            where: { id: student.userId, organizationId: actorOrganizationId },
            select: { id: true, email: true, role: true, studentProfile: { select: { id: true } } },
          })
        : null;
      if (student.userId && !studentUser) throw new Error("USER_NOT_FOUND");
      if (studentUser && (studentUser.role !== "STUDENT" || studentUser.studentProfile?.id !== student.id))
        throw new Error("STUDENT_ACCOUNT_CONFLICT");

      if (!studentUser) {
        const existingUser = await tx.user.findFirst({
          where: { organizationId: actorOrganizationId, email: { equals: validEmail.data, mode: "insensitive" } },
          select: { id: true, email: true, role: true, studentProfile: { select: { id: true } } },
        });
        if (existingUser?.role !== undefined && (existingUser.role !== "STUDENT" || existingUser.studentProfile))
          throw new Error("STUDENT_ACCOUNT_CONFLICT");
        studentUser = existingUser ?? await tx.user.create({
          data: {
            organizationId: actorOrganizationId,
            email: validEmail.data,
            name: student.fullName || lead.name,
            role: "STUDENT",
            status: "ACTIVE",
            passwordHash,
            passwordSetAt: new Date(),
            mustChangePassword: true,
          },
          select: { id: true, email: true, role: true, studentProfile: { select: { id: true } } },
        });
        await tx.student.update({
          where: { id_organizationId: { id: student.id, organizationId: actorOrganizationId } },
          data: { userId: studentUser.id },
        });
      } else {
        await tx.user.update({
          where: { id: studentUser.id },
          data: { passwordHash, passwordSetAt: new Date(), mustChangePassword: true },
        });
      }

      if (lead.organization.workspaceType === "INTERNAL") {
        const saved = {
          passwordCipher: encryptSecret(newPassword),
          // Required by the table, but no longer checked: student passwords do not expire.
          expiresAt: new Date(Date.now() + TEMPORARY_PASSWORD_TTL_MS),
        };
        await tx.studentTemporaryPassword.upsert({
          where: { userId: studentUser.id },
          create: { userId: studentUser.id, organizationId: actorOrganizationId, ...saved },
          update: saved,
        });
      }

      return { studentUserId: studentUser.id, studentEmail: studentUser.email, assigned };
    });

    await writeAudit({
      organizationId: actorOrganizationId,
      actorUserId,
      action: "auth.password_set",
      recordType: "User",
      recordId: resolved.studentUserId,
      metadata: { setByCounsellor: resolved.assigned },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    if (sendByEmail) await sendStudentLoginEmail(resolved.studentEmail, newPassword);

    return {
      success: true,
      message: sendByEmail ? "Login email sent successfully" : "Password set successfully",
      loginId: resolved.studentEmail,
    };
  });
}

export const shareChannelSchema = z.enum(["VIEW", "COPY", "WHATSAPP", "EMAIL"]);

/** Returns or emails the saved temporary password without changing it. The access is audited in the same transaction. */
export async function shareTemporaryPassword(
  leadId: string,
  channel: z.infer<typeof shareChannelSchema>,
  meta: RequestMeta,
  actorUserId: string,
  organizationId: string,
) {
  const login = await tenantTransaction(organizationId, async (tx) => {
    const { lead, actor, assigned } = await findLeadForStudentLogin(tx, leadId, organizationId, actorUserId);
    const allowed = actor.role === "CRM_ORGANIZATION_ADMIN" || (actor.role === "COUNSELLOR" && assigned);
    if (lead.organization.workspaceType !== "INTERNAL" || !allowed) throw new Error(NOT_ASSIGNED);

    const student = await tx.student.findFirst({
      where: { leadId, organizationId, cancelledAt: null },
      select: { user: { select: { id: true, email: true, status: true, temporaryPassword: true } } },
    });
    const user = student?.user;
    const saved = user?.temporaryPassword;
    if (!saved || user?.status !== "ACTIVE")
      throw new Error("TEMPORARY_PASSWORD_UNAVAILABLE");
    let password: string;
    try {
      password = decryptSecret(saved.passwordCipher);
    } catch {
      // The encryption key was changed after this password was saved.
      throw new Error("TEMPORARY_PASSWORD_UNAVAILABLE");
    }
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId,
        action: "auth.student_password_accessed",
        recordType: "User",
        recordId: user.id,
        metadata: { channel, leadId },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
    return { loginId: user.email, password };
  });

  if (channel === "EMAIL") {
    await sendStudentLoginEmail(login.loginId, login.password);
    return { loginId: login.loginId };
  }
  return { ...login, message: studentLoginMessage(login.loginId, login.password) };
}

export async function disableMfa(
  userId: string,
  password: string,
  code: string,
) {
  const user = await tenantPrisma.user.findUnique({ where: { id: userId } });
  const factor = await prisma.mfaFactor.findUnique({ where: { userId } });
  if (
    !user?.passwordHash ||
    !(await bcrypt.compare(password, user.passwordHash)) ||
    !factor?.confirmedAt
  )
    throw new Error("INVALID_MFA_PROOF");
  let accepted = verifyTotp(decryptSecret(factor.secretCipher), code);
  if (!accepted) {
    const recovery = await prisma.mfaRecoveryCode.findFirst({
      where: { userId, usedAt: null, codeHash: recoveryHash(code) },
    });
    if (recovery)
      accepted =
        (
          await prisma.mfaRecoveryCode.updateMany({
            where: { id: recovery.id, usedAt: null },
            data: { usedAt: new Date() },
          })
        ).count === 1;
  }
  if (!accepted) throw new Error("INVALID_MFA_PROOF");
  await prisma.$transaction(async (tx) => {
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.mfaFactor.deleteMany({ where: { userId } });
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
  await writeAudit({
    organizationId: user.organizationId,
    actorUserId: userId,
    action: "auth.mfa_disabled",
    recordType: "User",
    recordId: userId,
  });
}

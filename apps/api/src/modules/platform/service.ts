import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import {
  platformTransaction,
  prisma,
  type PlatformAuditContext,
} from "../../lib/prisma.js";
import type { WorkspaceType } from "../../generated/prisma/enums.js";
import {
  env,
  newRefreshToken,
  platformAccessToken,
  refreshExpiresAt,
  tokenHash,
} from "../../lib/tokens.js";
import { seedOrganizationRoles } from "../../lib/access/role-seed.js";
import { seedAdmissionLookups } from "../admissions/lookup-seed.js";
import { seedLeadManagerRole } from "../../lib/access/lead-manager-role.js";
import { seedLeadSources } from "../leads/source-seed.js";
import { sendNotificationBestEffort } from "../../lib/email.js";

const HASH_ROUNDS = 12;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  "not-a-real-platform-password",
  HASH_ROUNDS,
);

export type PlatformRequestMeta = { ipAddress?: string; userAgent?: string };
export type PlatformActionAuth = Pick<
  PlatformAuditContext,
  "platformAdminId" | "sessionId" | "ipAddress" | "userAgent"
>;

export const workspaceTypeAuditMetadata = (
  oldType: WorkspaceType | null,
  newType: WorkspaceType,
) => ({ workspaceTypeChange: { oldType, newType } });

const issueSession = async (
  admin: { id: string },
  meta: PlatformRequestMeta,
  familyId = randomUUID(),
) => {
  const raw = newRefreshToken();
  await prisma.platformSession.create({
    data: {
      platformAdminId: admin.id,
      tokenHash: tokenHash(raw),
      familyId,
      expiresAt: refreshExpiresAt(),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    },
  });
  return {
    accessToken: platformAccessToken({
      platformAdminId: admin.id,
      sessionId: familyId,
      tokenType: "PLATFORM_ADMIN",
      scope: "platform",
    }),
    refreshToken: raw,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  };
};

export async function login(
  email: string,
  password: string,
  meta: PlatformRequestMeta,
) {
  const normalized = email.trim().toLowerCase();
  const admin = await prisma.platformAdmin.findUnique({
    where: { email: normalized },
  });
  const passwordOk = await bcrypt.compare(
    password,
    admin?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );
  if (!admin || !passwordOk || admin.status !== "ACTIVE")
    throw new Error("INVALID_CREDENTIALS");
  const session = await issueSession(admin, meta);
  await sendNotificationBestEffort(
    admin.email,
    "New Platform Admin Login Detected",
    `Hello ${admin.name},\n\nA Platform Admin login was detected on ${new Date().toISOString()}.\nIP address: ${meta.ipAddress ?? "Unavailable"}\nBrowser/device: ${meta.userAgent ?? "Unavailable"}\n\nIf you did not perform this login, secure your account immediately.`,
  );
  return {
    ...session,
    user: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: "platform_admin" as const,
    },
  };
}

export async function logout(raw?: string) {
  if (!raw) return;
  const session = await prisma.platformSession.findUnique({
    where: { tokenHash: tokenHash(raw) },
  });
  if (!session) return;
  await prisma.platformSession.updateMany({
    where: { familyId: session.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function rotate(
  raw: string | undefined,
  meta: PlatformRequestMeta,
) {
  if (!raw) throw new Error("INVALID_REFRESH_TOKEN");
  const row = await prisma.platformSession.findUnique({
    where: { tokenHash: tokenHash(raw) },
    include: { platformAdmin: true },
  });
  if (
    !row ||
    row.revokedAt ||
    row.expiresAt <= new Date() ||
    row.platformAdmin.status !== "ACTIVE"
  )
    throw new Error("INVALID_REFRESH_TOKEN");
  const nextRaw = newRefreshToken();
  const nextId = randomUUID();
  const rotated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.platformSession.updateMany({
      where: { id: row.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date(), replacedBy: nextId },
    });
    if (claimed.count !== 1) return false;
    await tx.platformSession.create({
      data: {
        id: nextId,
        platformAdminId: row.platformAdminId,
        tokenHash: tokenHash(nextRaw),
        familyId: row.familyId,
        expiresAt: refreshExpiresAt(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
    return true;
  });
  if (!rotated) throw new Error("INVALID_REFRESH_TOKEN");
  return {
    accessToken: platformAccessToken({
      platformAdminId: row.platformAdminId,
      sessionId: row.familyId,
      tokenType: "PLATFORM_ADMIN",
      scope: "platform",
    }),
    refreshToken: nextRaw,
  };
}

export async function provisionOrganization(
  input: {
    name: string;
    slug: string;
    adminName: string;
    adminEmail: string;
    workspaceType?: WorkspaceType;
  },
  auth: PlatformActionAuth,
) {
  const email = input.adminEmail.trim().toLowerCase();
  const result = await platformTransaction(
    {
      ...auth,
      action: "platform.organization.provisioned",
    },
    async (tx) => {
      const existing = await tx.user.findUnique({ where: { email } });
      if (existing) throw new Error("EMAIL_IN_USE");
      if (
        input.workspaceType === "INTERNAL" &&
        await tx.organization.findFirst({ where: { workspaceType: "INTERNAL" }, select: { id: true } })
      )
        throw new Error("INTERNAL_WORKSPACE_EXISTS");
      const organization = await tx.organization.create({
        data: {
          name: input.name,
          slug: input.slug,
          ...(input.workspaceType ? { workspaceType: input.workspaceType } : {}),
        },
      });
      await seedOrganizationRoles(tx, organization.id, organization.workspaceType);
      await seedAdmissionLookups(tx, organization.id);
      await seedLeadSources(tx, organization.id);
      await seedLeadManagerRole(tx, organization.id);
      const admin = await tx.user.create({
        data: {
          organizationId: organization.id,
          email,
          name: input.adminName,
          role: "CRM_ORGANIZATION_ADMIN",
          status: "INVITED",
        },
      });
      const rawInvitationToken = newRefreshToken();
      await tx.authToken.create({
        data: {
          userId: admin.id,
          type: "INVITATION",
          tokenHash: tokenHash(rawInvitationToken),
          expiresAt: new Date(Date.now() + 7 * 86400_000),
        },
      });
      return { organization, admin, rawInvitationToken };
    },
    (value) => value.organization.id,
    (value) => workspaceTypeAuditMetadata(null, value.organization.workspaceType),
  );
  const url = `${env.FRONTEND_URL}/accept-invite?token=${encodeURIComponent(result.rawInvitationToken)}`;
  await sendNotificationBestEffort(
    result.admin.email,
    `You are invited to join ${result.organization.name}`,
    `Hello ${result.admin.name},\n\nYou are invited to join ${result.organization.name} as Organization Admin.\n\nAccept the invitation and create your password here:\n${url}\n\nThis invitation expires in 7 days.`,
  );
  return {
    organization: result.organization,
    admin: { id: result.admin.id, email: result.admin.email },
  };
}

export const listOrganizations = (auth: PlatformActionAuth) =>
  platformTransaction(
    {
      ...auth,
      action: "platform.organizations.listed",
      metadata: { scope: "all-organizations" },
    },
    (tx) =>
      tx.organization.findMany({
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          workspaceType: true,
          createdAt: true,
          _count: { select: { users: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
  );

export async function setOrganizationStatus(
  id: string,
  status: "ACTIVE" | "SUSPENDED",
  auth: PlatformActionAuth,
) {
  return platformTransaction(
    {
      ...auth,
      action: "platform.organization.status_changed",
      targetOrganizationId: id,
      metadata: { status },
    },
    async (tx) => {
      const organization = await tx.organization.update({
        where: { id },
        data: { status },
      });
      if (status === "SUSPENDED") {
        await tx.refreshToken.updateMany({
          where: { user: { organizationId: id }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return organization;
    },
  );
}

export async function setOrganizationWorkspaceType(
  id: string,
  workspaceType: WorkspaceType,
  auth: PlatformActionAuth,
) {
  const result = await platformTransaction(
    {
      ...auth,
      action: "platform.organization.workspace_type_changed",
      targetOrganizationId: id,
    },
    async (tx) => {
      const current = await tx.organization.findUnique({
        where: { id },
        select: { workspaceType: true },
      });
      if (!current) throw new Error("ORGANIZATION_NOT_FOUND");
      if (
        workspaceType === "INTERNAL" &&
        await tx.organization.findFirst({
          where: { workspaceType: "INTERNAL", id: { not: id } },
          select: { id: true },
        })
      )
        throw new Error("INTERNAL_WORKSPACE_EXISTS");
      const organization = await tx.organization.update({
        where: { id },
        data: { workspaceType },
      });
      return { organization, oldType: current.workspaceType, newType: workspaceType };
    },
    (value) => value.organization.id,
    (value) => workspaceTypeAuditMetadata(value.oldType, value.newType),
  );
  return result.organization;
}


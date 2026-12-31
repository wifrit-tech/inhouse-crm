import bcrypt from "bcrypt";
import type { Prisma } from "../../generated/prisma/client.js";
import { sendNotificationBestEffort } from "../../lib/email.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { HASH_ROUNDS } from "../auth/service.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { detectStudentDocumentType } from "../student/upload.js";
import type { YouTuberPasswordInput, YouTuberProfileInput } from "./schema.js";

interface Actor {
  organizationId: string;
  userId: string;
}

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Every action here starts from the signed-in user, so no other profile can be reached. */
const ownProfile = async (tx: Prisma.TransactionClient, { organizationId, userId }: Actor) => {
  const row = await tx.youTuber.findFirst({
    where: { organizationId, userId, isActive: true, user: { is: { role: "YOUTUBER", status: "ACTIVE" } } },
    select: {
      id: true,
      name: true,
      phone: true,
      stateId: true,
      photoFileKey: true,
      user: { select: { email: true, passwordHash: true } },
    },
  });
  if (!row?.user) throw new ApiError(403, "FORBIDDEN", "This page is only for YouTubers.");
  return { ...row, user: row.user };
};

const checkPassword = async (password: string | undefined, hash: string | null) => {
  if (!password) throw new ApiError(400, "PASSWORD_REQUIRED", "Enter your current password to change your email.");
  if (!hash || !(await bcrypt.compare(password, hash)))
    throw new ApiError(400, "INVALID_PASSWORD", "Your current password is incorrect.");
};

const audit = (tx: Prisma.TransactionClient, actor: Actor, recordId: string, action: string, metadata: Prisma.InputJsonObject = {}) =>
  tx.auditLog.create({
    data: { organizationId: actor.organizationId, actorUserId: actor.userId, action, recordType: "YouTuber", recordId, metadata },
  });

export const getOwnProfile = (actor: Actor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const profile = await ownProfile(tx, actor);
    const states = await tx.state.findMany({
      where: { OR: [{ isActive: true }, ...(profile.stateId ? [{ id: profile.stateId }] : [])] },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    return {
      name: profile.name,
      email: profile.user.email,
      phone: profile.phone,
      stateId: profile.stateId,
      hasPhoto: Boolean(profile.photoFileKey),
      states,
    };
  });

export const updateOwnProfile = async (actor: Actor, input: YouTuberProfileInput) => {
  const { organizationId, userId } = actor;
  const { currentPassword, ...details } = input;
  const before = await tenantTransaction(organizationId, (tx) => ownProfile(tx, actor));
  const emailChanged = details.email !== before.user.email;
  // The email is the sign-in name, so an unattended screen must not be enough to take over the login.
  if (emailChanged) await checkPassword(currentPassword, before.user.passwordHash);
  const changed = [
    ...(["name", "phone", "stateId"] as const).filter((field) => details[field] !== before[field]),
    ...(emailChanged ? ["email"] : []),
  ];
  if (!changed.length) return;

  try {
    await tenantTransaction(organizationId, async (tx) => {
      if (
        details.stateId !== before.stateId &&
        !(await tx.state.findFirst({ where: { id: details.stateId, isActive: true }, select: { id: true } }))
      )
        throw new ApiError(400, "INVALID_STATE", "Choose a state from the list.");
      const sameName = await tx.youTuber.findFirst({
        where: { organizationId, id: { not: before.id }, name: { equals: details.name, mode: "insensitive" } },
        select: { id: true },
      });
      if (sameName) throw new ApiError(409, "NAME_IN_USE", "Another YouTuber already uses this name. Use a different name.");
      await tx.user.update({
        where: { id: userId, organizationId },
        data: { name: details.name, email: details.email, phone: details.phone },
        select: { id: true },
      });
      await tx.youTuber.update({ where: { id: before.id, organizationId }, data: details, select: { id: true } });
      // Reset links already sent to the old address must stop working.
      if (emailChanged)
        await tx.authToken.updateMany({ where: { userId, type: "PASSWORD_RESET", usedAt: null }, data: { usedAt: new Date() } });
      await audit(tx, actor, before.id, "youtuber.profile_updated", { fields: changed });
    });
  } catch (error) {
    // Emails are unique across all organizations.
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002")
      throw new ApiError(409, "EMAIL_IN_USE", "This email or name is already in use. Use another one.");
    throw error;
  }
  if (emailChanged)
    await sendNotificationBestEffort(
      before.user.email,
      "Your CRM sign-in email was changed",
      `Hello ${details.name},\n\nThe email address you use to sign in was changed. If you did not do this, contact your organization right away.`,
    );
};

/** Keeps this device signed in and signs out every other one. */
export const changeOwnPassword = async (actor: Actor & { sessionId: string }, input: YouTuberPasswordInput) => {
  const profile = await tenantTransaction(actor.organizationId, (tx) => ownProfile(tx, actor));
  await checkPassword(input.currentPassword, profile.user.passwordHash);
  const passwordHash = await bcrypt.hash(input.newPassword, HASH_ROUNDS);
  await tenantTransaction(actor.organizationId, async (tx) => {
    await tx.user.update({
      where: { id: actor.userId, organizationId: actor.organizationId },
      data: { passwordHash, passwordSetAt: new Date(), mustChangePassword: false },
      select: { id: true },
    });
    await tx.refreshToken.updateMany({
      where: { userId: actor.userId, familyId: { not: actor.sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.authToken.updateMany({
      where: { userId: actor.userId, type: "PASSWORD_RESET", usedAt: null },
      data: { usedAt: new Date() },
    });
    await audit(tx, actor, profile.id, "youtuber.password_changed");
  });
};

export const getOwnPhotoKey = async (actor: Actor) => {
  const { photoFileKey } = await tenantTransaction(actor.organizationId, (tx) => ownProfile(tx, actor));
  if (!photoFileKey) throw new ApiError(404, "NOT_FOUND", "You have not added a photo yet.");
  return photoFileKey;
};

/** Pass null to remove the photo. */
export const setOwnPhoto = async (actor: Actor, file: Buffer | null) => {
  if (file && ![".jpg", ".png"].includes(detectStudentDocumentType(file)?.extension ?? ""))
    throw new ApiError(415, "INVALID_FILE_TYPE", "Choose a JPG or PNG photo.");
  const { id } = await tenantTransaction(actor.organizationId, (tx) => ownProfile(tx, actor));
  const photoFileKey = file
    ? (await storeStudentFile({ organizationId: actor.organizationId, studentId: id, file, maxBytes: MAX_PHOTO_BYTES })).fileKey
    : null;
  let previous: string | null;
  try {
    previous = await tenantTransaction(actor.organizationId, async (tx) => {
      const current = await ownProfile(tx, actor);
      await tx.youTuber.update({ where: { id, organizationId: actor.organizationId }, data: { photoFileKey }, select: { id: true } });
      await audit(tx, actor, id, file ? "youtuber.photo_updated" : "youtuber.photo_removed");
      return current.photoFileKey;
    });
  } catch (error) {
    if (photoFileKey) await removeStoredFile(photoFileKey);
    throw error;
  }
  if (previous) await removeStoredFile(previous);
};

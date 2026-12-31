import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client.js";
import { env } from "./tokens.js";

const key = env.EMPLOYEE_PASSWORD_KEY ? createHash("sha256").update(env.EMPLOYEE_PASSWORD_KEY).digest() : null;

/** False when EMPLOYEE_PASSWORD_KEY is not set. Passwords then work as usual, but none can be viewed. */
export const canViewPasswords = key !== null;

/** The employee's ID is part of the encryption, so a copy moved to another employee cannot be read. */
export const encryptEmployeePassword = (userId: string, password: string): string | null => {
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url")).join(".");
};

/** Null when the copy cannot be read, for example because the key was changed. */
export const decryptEmployeePassword = (userId: string, passwordCipher: string): string | null => {
  const [iv, tag, body] = passwordCipher.split(".").map((part) => Buffer.from(part, "base64url"));
  if (!key || !iv || !tag || !body) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 }).setAAD(Buffer.from(userId)).setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
};

/**
 * Call this in the same transaction wherever an employee's password is set. Keeps a copy for employees of INTERNAL
 * workspaces only, never for Organization Admins, students or YouTubers. An old copy is removed when a new one cannot be made.
 */
export const saveEmployeePassword = async (tx: PrismaClient, organizationId: string, userId: string, password: string) => {
  const employee = await tx.user.findFirst({
    where: {
      id: userId,
      organizationId,
      role: { notIn: ["STUDENT", "YOUTUBER", "CRM_ORGANIZATION_ADMIN"] },
      studentProfile: { is: null },
      organization: { workspaceType: "INTERNAL" },
    },
    select: { id: true },
  });
  if (!employee) return;
  const passwordCipher = encryptEmployeePassword(userId, password);
  if (passwordCipher)
    await tx.employeePassword.upsert({
      where: { userId },
      create: { userId, organizationId, passwordCipher },
      update: { passwordCipher },
    });
  else await tx.employeePassword.deleteMany({ where: { userId, organizationId } });
};

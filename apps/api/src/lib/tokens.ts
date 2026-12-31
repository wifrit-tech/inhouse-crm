import jwt from "jsonwebtoken";
import { randomBytes, createHmac } from "node:crypto";
import { z } from "zod";
export const META_GRAPH_FETCH_TIMEOUT_MS = 8_000;

const optionalSetting = z.string().trim().optional().transform((value) => value || undefined);

export const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_PLATFORM_ACCESS_SECRET: z.string().min(32),
  MFA_CHALLENGE_SECRET: z.string().min(32),
  WEB_ORIGIN: z.string().url(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  META_WORKER_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  META_WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().max(5_000).default(1_000),
  META_WORKER_BATCH_SIZE: z.coerce.number().int().positive().default(1),
  META_WORKER_LEASE_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  COOKIE_DOMAIN: z.string().optional(),
  MFA_ENCRYPTION_KEY: z.string().min(32),
  EMAIL_FROM: z.string().default("CRM <no-reply@localhost>"),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  SMTP_SECURE: z.enum(["true", "false"]).transform((value) => value === "true"),
  SMTP_USER: z.string().email(),
  SMTP_PASS: z.string().min(1),
  SMTP_SENDER_EMAIL: z.string().email(),
  SMTP_SENDER_NAME: z.string().min(1).max(100),
  // Encrypts the copy of employee passwords the Organization Admin can view. Without it no copy is kept.
  EMPLOYEE_PASSWORD_KEY: optionalSetting.refine((value) => !value || value.length >= 32, "Must be at least 32 characters"),
  RAZORPAY_KEY_ID: optionalSetting,
  RAZORPAY_KEY_SECRET: optionalSetting,
  RAZORPAY_WEBHOOK_SECRET: optionalSetting,
  FRONTEND_URL: z
    .string()
    .url()
    .default(process.env.WEB_ORIGIN ?? "http://localhost:3000"),
}).superRefine((values, ctx) => {
  const razorpaySettings = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"] as const;
  if (razorpaySettings.some((name) => values[name]))
    for (const name of razorpaySettings)
      if (!values[name])
        ctx.addIssue({ code: "custom", path: [name], message: "Set all three RAZORPAY_* values, or none of them" });
  if (values.RAZORPAY_KEY_ID?.startsWith("rzp_live_") && values.NODE_ENV !== "production")
    ctx.addIssue({ code: "custom", path: ["RAZORPAY_KEY_ID"], message: "Live Razorpay keys are allowed only in production" });
  if (
    values.META_WORKER_LEASE_TIMEOUT_MS <
    META_GRAPH_FETCH_TIMEOUT_MS + 5_000
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["META_WORKER_LEASE_TIMEOUT_MS"],
      message: `Must be at least ${META_GRAPH_FETCH_TIMEOUT_MS + 5_000}ms (Graph timeout plus 5000ms lease margin)`,
    });
  }
});

export const env = envSchema.parse(process.env);

export type AccessClaims = {
  userId: string;
  organizationId: string;
  role: string;
  sessionId: string;
};
export type PlatformAccessClaims = {
  platformAdminId: string;
  sessionId: string;
  tokenType: "PLATFORM_ADMIN";
  scope: "platform";
};

export const accessToken = (claims: AccessClaims) =>
  jwt.sign({ ...claims, purpose: "crm-access" }, env.JWT_ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: "15m",
    issuer: "crm-api",
    audience: "crm-web",
  });

export const verifyAccessToken = (token: string): AccessClaims => {
  const claims = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ["HS256"],
    issuer: "crm-api",
    audience: "crm-web",
  }) as AccessClaims & { purpose?: string };
  if (claims.purpose !== "crm-access") throw new Error("INVALID_TOKEN_PURPOSE");
  return claims;
};

export const platformAccessToken = (claims: PlatformAccessClaims) =>
  jwt.sign(
    {
      ...claims,
      purpose: "platform-access",
      jti: randomBytes(16).toString("hex"),
    },
    env.JWT_PLATFORM_ACCESS_SECRET,
    {
      algorithm: "HS256",
      expiresIn: "15m",
      issuer: "crm-api",
      audience: "crm-platform",
    },
  );
export const verifyPlatformAccessToken = (
  token: string,
): PlatformAccessClaims => {
  const claims = jwt.verify(token, env.JWT_PLATFORM_ACCESS_SECRET, {
    algorithms: ["HS256"],
    issuer: "crm-api",
    audience: "crm-platform",
  }) as PlatformAccessClaims & { purpose?: string };
  if (
    claims.purpose !== "platform-access" ||
    claims.tokenType !== "PLATFORM_ADMIN"
  )
    throw new Error("INVALID_TOKEN_PURPOSE");
  return claims;
};

export const newRefreshToken = () => randomBytes(48).toString("base64url");

export const tokenHash = (token: string) =>
  createHmac("sha256", env.JWT_REFRESH_SECRET).update(token).digest("hex");

export const refreshExpiresAt = () =>
  new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

export const challengeToken = (userId: string) =>
  jwt.sign({ userId, purpose: "mfa" }, env.MFA_CHALLENGE_SECRET, {
    algorithm: "HS256",
    expiresIn: "5m",
    issuer: "crm-api",
    audience: "crm-mfa",
  });

export const verifyChallenge = (token: string) =>
  jwt.verify(token, env.MFA_CHALLENGE_SECRET, {
    algorithms: ["HS256"],
    issuer: "crm-api",
    audience: "crm-mfa",
  }) as { userId: string; purpose: string };

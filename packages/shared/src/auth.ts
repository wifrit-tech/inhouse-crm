import { z } from "zod";
import { ASSIGNABLE_ROLES } from "./roles.ts";
/**
 * Accepts any email address from any domain (e.g. @gmail.com, @yopmail.com,
 * @xyz) as long as it has the basic `local@domain` shape.
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((value) => /^[^\s@]+@[^\s@]+$/.test(value), {
    message: "Enter a valid email address",
  });
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(1024),
});
export const passwordSchema = z
  .string()
  .min(12)
  .max(128)
  .regex(/[a-z]/)
  .regex(/[A-Z]/)
  .regex(/[0-9]/)
  .regex(/[^A-Za-z0-9]/)
  .refine(
    (value) => new TextEncoder().encode(value).length <= 72,
    "Password must be at most 72 UTF-8 bytes",
  );
export const tokenPasswordSchema = z.object({
  token: z.string().min(32).max(512),
  password: passwordSchema,
  confirmPassword: passwordSchema,
}).refine((input) => input.password === input.confirmPassword, {
  message: "Password and confirm password do not match",
  path: ["confirmPassword"],
});
export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(ASSIGNABLE_ROLES).optional(),
  customRoleId: z.string().trim().min(1).optional(),
}).refine((input) => Boolean(input.role) !== Boolean(input.customRoleId), { message: "Choose exactly one role" });
export const mfaCodeSchema = z.object({
  code: z.string().regex(/^(?:\d{6}|[A-Fa-f0-9]{4}(?:-[A-Fa-f0-9]{4}){2})$/),
});
export const mfaDisableSchema = z.object({
  password: z.string().min(1).max(128),
  code: mfaCodeSchema.shape.code,
});
export const createLeadSchema = z.object({
  name: z.string().trim().min(1).max(160),
  email: emailSchema.nullish(),
  companyName: z.string().trim().max(160).nullish(),
});

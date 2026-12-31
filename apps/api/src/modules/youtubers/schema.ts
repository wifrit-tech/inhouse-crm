import { z } from "zod";
import { emailSchema, passwordSchema } from "@crm/shared";

const PHONE_MESSAGE = "Enter a 10-digit Indian mobile number.";

export const youTuberCreateSchema = z
  .object({
    name: z.string().trim().min(2, "Enter the YouTuber's name.").max(160),
    email: emailSchema,
    /** Saved as ten digits. */
    phone: z
      .string()
      .trim()
      .transform((value) => value.replace(/[\s-]/g, "").replace(/^(?:\+?91(?=\d{10}$)|0(?=\d{10}$))/, ""))
      .refine((value) => /^[6-9]\d{9}$/.test(value), PHONE_MESSAGE),
    stateId: z.string().trim().min(1, "Choose a state.").max(128),
  })
  .strict();

/** The current password is needed only when the email changes. */
export const youTuberProfileSchema = youTuberCreateSchema.extend({ currentPassword: z.string().max(200).optional() }).strict();
export const youTuberPasswordSchema = z
  .object({ currentPassword: z.string().min(1, "Enter your current password.").max(200), newPassword: passwordSchema })
  .strict();

export const youTuberListSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(200).optional(),
  })
  .strict();

export const youTuberStatusSchema = z.object({ active: z.boolean() }).strict();

export type YouTuberCreateInput = z.infer<typeof youTuberCreateSchema>;
export type YouTuberProfileInput = z.infer<typeof youTuberProfileSchema>;
export type YouTuberPasswordInput = z.infer<typeof youTuberPasswordSchema>;
export type YouTuberListQuery = z.infer<typeof youTuberListSchema>;

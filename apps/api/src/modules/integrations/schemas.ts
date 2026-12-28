import { z } from "zod";
import { LEAD_PURPOSE_VALUES } from "@crm/shared";

export const externalLeadPlatformSchema = z.enum([
  "META",
  "GOOGLE",
  "WHATSAPP",
  "WEBSITE",
]);

export const normalizedExternalLeadSchema = z
  .object({
    platform: externalLeadPlatformSchema,
    externalLeadId: z.string().trim().min(1).max(255),
    name: z.string().trim().min(1).max(160),
    phone: z.string().max(24).optional(),
    email: z.string().max(254).optional(),
    course: z.string().trim().max(160).optional(),
    campaign: z.string().trim().max(160).optional(),
    areaName: z.string().trim().max(160).optional(),
    pincode: z.string().trim().max(16).optional(),
    purpose: z.enum(LEAD_PURPOSE_VALUES).optional(),
    purposeNote: z.string().trim().max(500).optional(),
    rawMeta: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.purpose === "OTHER" && !input.purposeNote?.trim())
      ctx.addIssue({
        code: "custom",
        path: ["purposeNote"],
        message: "Purpose note is required when purpose is OTHER",
      });
    if (input.purpose && input.purpose !== "OTHER" && input.purposeNote)
      ctx.addIssue({
        code: "custom",
        path: ["purposeNote"],
        message: "Purpose note is only allowed when purpose is OTHER",
      });
  });

export const mockExternalLeadSchema = z
  .object({
    connectionId: z.string().trim().min(1).max(128),
    ...normalizedExternalLeadSchema.shape,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.purpose === "OTHER" && !input.purposeNote?.trim())
      ctx.addIssue({
        code: "custom",
        path: ["purposeNote"],
        message: "Purpose note is required when purpose is OTHER",
      });
    if (input.purpose && input.purpose !== "OTHER" && input.purposeNote)
      ctx.addIssue({
        code: "custom",
        path: ["purposeNote"],
        message: "Purpose note is only allowed when purpose is OTHER",
      });
  });

export type NormalizedExternalLead = z.infer<
  typeof normalizedExternalLeadSchema
>;

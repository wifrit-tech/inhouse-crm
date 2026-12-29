import { createCrmLeadSchema } from "@crm/shared";
import { z } from "zod";

export const BRANCH_TYPE_CATEGORY = "branch_type";

/** Omitted keeps the saved value; an empty value clears it. */
const optionalText = (max: number, name: string) =>
  z.string().trim().max(max, `${name} must be ${max} characters or fewer.`)
    .nullable().transform((value) => value || null).optional();

const branchFields = {
  branchName: z.string({ error: "Enter the branch title." }).trim().min(1, "Enter the branch title.").max(160, "Title must be 160 characters or fewer."),
  stateId: z.string({ error: "Choose a state." }).trim().min(1, "Choose a state.").max(128, "Choose a state."),
  city: optionalText(120, "City"),
  address: optionalText(500, "Address"),
  pincode: optionalText(20, "Pincode"),
  managerId: optionalText(128, "Manager"),
  branchTypeId: optionalText(128, "Branch type"),
  contactNumber: z.string().trim()
    .refine((value) => !value || createCrmLeadSchema.shape.phone.safeParse(value).success, "Enter a 10-digit phone number, optionally starting with 0 or +91.")
    .nullable().transform((value) => value || null).optional(),
  openingDate: z.string()
    .refine((value) => !value || z.iso.date().safeParse(value).success, "Enter the opening date as DD-MM-YYYY.")
    .nullable().transform((value) => (value ? new Date(value) : null)).optional(),
};

export const branchCreateSchema = z.object(branchFields);
export const branchUpdateSchema = z.object({ ...branchFields, isActive: z.boolean() }).partial();
export type BranchInput = z.infer<typeof branchUpdateSchema>;

export const branchListSchema = z.object({
  search: z.string().trim().max(160).optional(),
  stateId: z.string().trim().max(128).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const buildBranchWhere = (organizationId: string, permittedIds: string[] | null, filters: z.infer<typeof branchListSchema>) => ({
  organizationId,
  ...(permittedIds ? { id: { in: permittedIds } } : {}),
  ...(filters.stateId ? { stateId: filters.stateId } : {}),
  ...(filters.status ? { isActive: filters.status === "ACTIVE" } : {}),
  ...(filters.search ? {
    OR: [
      ...["branchName", "city", "address", "contactNumber"].map((field) => ({ [field]: { contains: filters.search, mode: "insensitive" as const } })),
      ...(/^\d{1,9}$/.test(filters.search) ? [{ branchNumber: Number(filters.search) }] : []),
    ],
  } : {}),
});

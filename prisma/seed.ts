import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { passwordSchema } from "@crm/shared";
import { PrismaClient } from "../apps/api/src/generated/prisma/client.js";
import { seedOrganizationRoles } from "../apps/api/src/lib/access/role-seed.js";
import { seedLeadManagerRole } from "../apps/api/src/lib/access/lead-manager-role.js";
import { seedLeadSources } from "../apps/api/src/modules/leads/source-seed.js";
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
async function main() {
  const india = await db.country.upsert({
    where: { isoCode: "IN" },
    update: { name: "India", phoneCode: "+91", isActive: true },
    create: { name: "India", isoCode: "IN", phoneCode: "+91" },
  });
  const indianStates = [
    ["Andhra Pradesh", "AP"],
    ["Arunachal Pradesh", "AR"],
    ["Assam", "AS"],
    ["Bihar", "BR"],
    ["Chhattisgarh", "CG"],
    ["Goa", "GA"],
    ["Gujarat", "GJ"],
    ["Haryana", "HR"],
    ["Himachal Pradesh", "HP"],
    ["Jharkhand", "JH"],
    ["Karnataka", "KA"],
    ["Kerala", "KL"],
    ["Madhya Pradesh", "MP"],
    ["Maharashtra", "MH"],
    ["Manipur", "MN"],
    ["Meghalaya", "ML"],
    ["Mizoram", "MZ"],
    ["Nagaland", "NL"],
    ["Odisha", "OD"],
    ["Punjab", "PB"],
    ["Rajasthan", "RJ"],
    ["Sikkim", "SK"],
    ["Tamil Nadu", "TN"],
    ["Telangana", "TS"],
    ["Tripura", "TR"],
    ["Uttar Pradesh", "UP"],
    ["Uttarakhand", "UK"],
    ["West Bengal", "WB"],
    ["Andaman and Nicobar Islands", "AN"],
    ["Chandigarh", "CH"],
    ["Dadra and Nagar Haveli and Daman and Diu", "DH"],
    ["Delhi", "DL"],
    ["Jammu and Kashmir", "JK"],
    ["Ladakh", "LA"],
    ["Lakshadweep", "LD"],
    ["Puducherry", "PY"],
  ] as const;
  for (const [name, stateCode] of indianStates) {
    await db.state.upsert({
      where: { countryId_stateCode: { countryId: india.id, stateCode } },
      update: { name, isActive: true },
      create: { countryId: india.id, name, stateCode },
    });
  }
  const name = process.env.CRM_ORGANIZATION_NAME;
  const slug = process.env.CRM_ORGANIZATION_SLUG;
  const email = process.env.CRM_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.CRM_ADMIN_PASSWORD;
  const platformEmail = (process.env.NEW_ADMIN_EMAIL ?? process.env.PLATFORM_ADMIN_EMAIL)?.trim().toLowerCase();
  const platformPassword = process.env.PLATFORM_ADMIN_PASSWORD;
  if (Boolean(platformEmail) !== Boolean(platformPassword))
    throw new Error(
      "Set NEW_ADMIN_EMAIL (or PLATFORM_ADMIN_EMAIL) and PLATFORM_ADMIN_PASSWORD, or omit both.",
    );
  if (platformEmail && platformPassword) {
    if (!passwordSchema.safeParse(platformPassword).success)
      throw new Error("PLATFORM_ADMIN_PASSWORD must be a strong password.");
    await db.platformAdmin.upsert({
      where: { email: platformEmail },
      update: {
        name: "Platform Administrator",
        passwordHash: await bcrypt.hash(platformPassword, 12),
        status: "ACTIVE",
      },
      create: {
        email: platformEmail,
        name: "Platform Administrator",
        passwordHash: await bcrypt.hash(platformPassword, 12),
        status: "ACTIVE",
      },
    });
  }
  const organizationValues = [name, slug, email, password];
  if (
    organizationValues.some(Boolean) &&
    organizationValues.some((value) => !value)
  )
    throw new Error(
      "Set all CRM organization and administrator environment variables, or omit all of them.",
    );
  if (name && slug && email && password) {
    if (!passwordSchema.safeParse(password).success)
      throw new Error("CRM_ADMIN_PASSWORD must be a strong password.");
    const organization = await db.organization.upsert({
      where: { slug },
      update: { name },
      create: { name, slug },
    });
    const existingAdmin = await db.user.findUnique({ where: { email } });
    if (existingAdmin && existingAdmin.organizationId !== organization.id) {
      throw new Error(
        "CRM_ADMIN_EMAIL is already attached to a different organization.",
      );
    }
    await seedOrganizationRoles(db, organization.id, organization.workspaceType);
    await db.$transaction((tx) => seedLeadSources(tx, organization.id));
    await db.$transaction((tx) => seedLeadManagerRole(tx, organization.id));
    const passwordHash =
      existingAdmin?.passwordHash ?? (await bcrypt.hash(password, 12));
    // Without these, sign-in treats the password as an expired temporary one.
    const passwordState = {
      passwordSetAt: existingAdmin?.passwordSetAt ?? new Date(),
      mustChangePassword: false,
    };
    await db.user.upsert({
      where: { email },
      update: {
        role: "CRM_ORGANIZATION_ADMIN",
        status: "ACTIVE",
        passwordHash,
        ...passwordState,
      },
      create: {
        organizationId: organization.id,
        email,
        name: "CRM Organization Admin",
        passwordHash,
        ...passwordState,
        role: "CRM_ORGANIZATION_ADMIN",
        status: "ACTIVE",
      },
    });
  }
  if (!platformEmail && !name)
    throw new Error(
      "Set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD to bootstrap the platform.",
    );
}
main().finally(async () => db.$disconnect());

// Made-up demo data for local development. Run it through `npm run db:setup`.
// It only adds what is missing, so existing rows and passwords are never changed.
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { passwordSchema } from "@crm/shared";
import { PrismaClient } from "../apps/api/src/generated/prisma/client.js";
import { seedOrganizationRoles } from "../apps/api/src/lib/access/role-seed.js";
import { seedAdmissionLookups } from "../apps/api/src/modules/admissions/lookup-seed.js";

const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.searchParams.has("host"))
  throw new Error("Demo data can only be added to a database on this computer.");
const password = process.env.DEMO_USER_PASSWORD ?? "";
if (!passwordSchema.safeParse(password).success)
  throw new Error("DEMO_USER_PASSWORD needs at least 12 characters with upper and lower case letters, a number and a symbol.");
const slug = process.env.DEMO_ORGANIZATION_SLUG;
if (!slug) throw new Error("Run this seed with npm run db:setup.");

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.toString() }) });

const users = [
  ["admin.demo@example.com", "Demo Admin", "CRM_ORGANIZATION_ADMIN"],
  ["counsellor.demo@example.com", "Demo Counsellor", "COUNSELLOR"],
  ["accounts.demo@example.com", "Demo Accounts", "ACCOUNTS"],
  ["admission.demo@example.com", "Demo Admission", "ADMISSION"],
] as const;
const leads = [
  ["Demo Student One", "NEW", "WEBSITE", "MBBS"],
  ["Demo Student Two", "CONTACTED", "REFERRAL", "BDS"],
  ["Demo Student Three", "QUALIFIED", "WHATSAPP", "MBBS"],
  ["Demo Student Four", "FOLLOW_UP", "MANUAL", "B.Sc Nursing"],
  ["Demo Student Five", "FOLLOW_UP", "WEBSITE", "MBBS"],
  ["Demo Student Six", "LOST", "OTHER", "BAMS"],
] as const;

async function main() {
  const passwordHash = await bcrypt.hash(password, 12);
  const organization = await db.organization.upsert({
    where: { slug },
    update: {},
    create: { name: "Demo Consultancy", slug, workspaceType: "INTERNAL" },
  });
  const organizationId = organization.id;
  const country = await db.country.findUniqueOrThrow({ where: { isoCode: "IN" } });
  const state = await db.state.findUniqueOrThrow({
    where: { countryId_stateCode: { countryId: country.id, stateCode: "DL" } },
  });
  await db.$transaction(
    async (transaction) => {
      const tx = transaction as unknown as PrismaClient;
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
      await seedOrganizationRoles(tx, organizationId, organization.workspaceType);
      await seedAdmissionLookups(tx, organizationId);

      const ids: Record<string, string> = {};
      for (const [email, name, role] of users) {
        const user = await tx.user.upsert({
          where: { email },
          update: {},
          create: { organizationId, email, name, role, passwordHash, passwordSetAt: new Date(), mustChangePassword: false, status: "ACTIVE" },
        });
        ids[role] = user.id;
      }
      const adminId = ids.CRM_ORGANIZATION_ADMIN!;
      const counsellorId = ids.COUNSELLOR!;

      const branch = await tx.branch.upsert({
        where: { organizationId_branchCode: { organizationId, branchCode: "DEMO-DEL" } },
        update: {},
        create: { organizationId, stateId: state.id, branchName: "Demo Delhi Branch", branchCode: "DEMO-DEL", branchNumber: 1, city: "New Delhi" },
      });
      await tx.organizationBranchNumberCounter.createMany({ data: [{ organizationId, nextBranchNumber: 2 }], skipDuplicates: true });
      await tx.branchUser.createMany({ data: [{ organizationId, branchId: branch.id, userId: counsellorId }], skipDuplicates: true });
      await tx.college.createMany({
        data: ["Demo Medical College", "Demo Dental College"].map((name) => ({ organizationId, name, city: "New Delhi", country: "India", countryId: country.id })),
        skipDuplicates: true,
      });
      await tx.leadSource.createMany({
        data: [["Website", "WEBSITE"], ["Referral", "REFERRAL"], ["Walk-in", "WALK_IN"]].map(([name, code]) => ({ organizationId, name: name!, code: code! })),
        skipDuplicates: true,
      });

      for (const [index, [name, lifecycleStatus, source, course]] of leads.entries()) {
        const phone = `900000000${index + 1}`;
        const normalizedPhone = `91${phone}`;
        if (await tx.lead.findFirst({ where: { organizationId, normalizedPhone } })) continue;
        const email = `student${index + 1}.demo@example.com`;
        const nextFollowUpAt = lifecycleStatus === "FOLLOW_UP" ? new Date(Date.now() + (index + 1) * 86_400_000) : null;
        const lead = await tx.lead.create({
          data: {
            organizationId, ownerId: adminId, createdById: adminId, assignedToId: counsellorId,
            name, phone, normalizedPhone, email, normalizedEmail: email, course, source, lifecycleStatus, nextFollowUpAt,
            purpose: "COURSE_ENQUIRY", stateId: state.id, branchId: branch.id,
            ...(lifecycleStatus === "LOST" ? { lostAt: new Date(), lostReason: "Demo data" } : {}),
          },
        });
        await tx.leadActivity.create({ data: { organizationId, leadId: lead.id, actorId: adminId, type: "CREATED", metadata: { lifecycleStatus, source } } });
        await tx.leadAssignment.create({
          data: { organizationId, leadId: lead.id, branchId: branch.id, toEmployeeId: counsellorId, assignedById: adminId, assignmentType: "MANUAL", reason: "Demo data" },
        });
        if (nextFollowUpAt)
          await tx.leadFollowUp.create({
            data: { organizationId, leadId: lead.id, employeeId: counsellorId, createdById: adminId, scheduledAt: nextFollowUpAt, type: "CALL", notes: "Demo follow-up call" },
          });
      }
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
  console.log("Demo logins (password is DEMO_USER_PASSWORD in .env, as it was when they were first created):");
  for (const [email, , role] of users) console.log(`  ${email}  ${role}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => db.$disconnect());

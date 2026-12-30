/**
 * Dummy lead seeder for local development.
 *
 * Usage:
 *   npx tsx prisma/seed-leads.ts                      # 50 leads into the default organization
 *   npx tsx prisma/seed-leads.ts --count=120          # custom volume
 *   npx tsx prisma/seed-leads.ts --org=acme-sales     # target an organization by slug
 *
 * Connects through MIGRATION_DATABASE_URL (the `crm_migrator` role) because that role
 * owns the tables and is therefore not subject to the non-forced RLS policies on Lead.
 * The `crm_app` runtime role cannot insert without an organization context.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { normalizeLeadEmail, normalizeLeadPhone } from "@crm/shared";
import { PrismaClient } from "../apps/api/src/generated/prisma/client.js";

const connectionString =
  process.env.MIGRATION_DATABASE_URL ??
  process.env.DATABASE_URL ??
  (process.env.NODE_ENV === "production"
    ? process.env.NEON_DATABASE_URL
    : process.env.LOCAL_DATABASE_URL);

if (!connectionString) {
  throw new Error(
    "No database URL found. Set MIGRATION_DATABASE_URL (or LOCAL_DATABASE_URL) in the repository root .env.",
  );
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const arg = (name: string) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];

const COUNT = Number(arg("count") ?? 50);
const ORG_SLUG = arg("org");

if (!Number.isInteger(COUNT) || COUNT < 1 || COUNT > 5000) {
  throw new Error("--count must be an integer between 1 and 5000.");
}

/** Deterministic PRNG so repeated runs produce a stable, reviewable dataset. */
let seed = 20261226;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = <T>(items: readonly T[]): T =>
  items[Math.floor(random() * items.length)]!;
const pickOrNull = <T>(items: readonly T[], nullChance: number): T | null =>
  random() < nullChance ? null : pick(items);
const int = (min: number, max: number) =>
  min + Math.floor(random() * (max - min + 1));

const FIRST_NAMES = [
  "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Krishna",
  "Ishaan", "Rudra", "Ananya", "Diya", "Aadhya", "Saanvi", "Myra", "Anika",
  "Navya", "Kiara", "Riya", "Ira", "Rohan", "Kabir", "Dhruv", "Yash",
  "Neha", "Pooja", "Sneha", "Kavya", "Meera", "Tanvi", "Harsh", "Nikhil",
  "Rahul", "Siddharth", "Ayesha", "Fatima", "Zara", "Imran", "Farhan", "Sana",
];

const LAST_NAMES = [
  "Sharma", "Verma", "Patel", "Reddy", "Nair", "Iyer", "Gupta", "Singh",
  "Chauhan", "Mehta", "Joshi", "Desai", "Kulkarni", "Bose", "Banerjee",
  "Chatterjee", "Rao", "Pillai", "Menon", "Khan", "Ahmed", "Sheikh",
  "Mishra", "Tiwari", "Yadav", "Jain", "Agarwal", "Kapoor", "Malhotra", "Bhat",
];

const COURSES = [
  "MBBS", "BDS", "BAMS", "BHMS", "B.Pharm", "B.Sc Nursing", "BPT",
  "B.Tech Computer Science", "B.Tech Mechanical", "BBA", "B.Com", "MBA",
  "MCA", "M.Sc Biotechnology", "BA Psychology",
];

const CITIES = [
  "Mumbai", "Pune", "Nagpur", "Bengaluru", "Mysuru", "Chennai", "Coimbatore",
  "Hyderabad", "Warangal", "Kochi", "Thiruvananthapuram", "Ahmedabad", "Surat",
  "Jaipur", "Jodhpur", "Lucknow", "Kanpur", "Patna", "Bhopal", "Indore",
  "Kolkata", "Bhubaneswar", "Guwahati", "Chandigarh", "Ludhiana", "Dehradun",
];

const PURPOSES = [
  "COURSE_ENQUIRY", "ADMISSION", "FEES_PRICING", "DEMO_REQUEST",
  "CALLBACK_REQUEST", "OTHER",
] as const;

const SOURCES = [
  "MANUAL", "WEBSITE", "ADS", "WHATSAPP", "META_ADS", "REFERRAL", "OTHER",
] as const;

const LIFECYCLE = [
  "NEW", "NEW", "NEW", "CONTACTED", "CONTACTED", "QUALIFIED",
  "FOLLOW_UP", "FOLLOW_UP", "CONVERTED", "LOST", "INVALID",
] as const;

const PRIORITIES = ["LOW", "MEDIUM", "MEDIUM", "HIGH", "URGENT"] as const;
const GENDERS = ["MALE", "FEMALE", "OTHER"] as const;

const CAMPAIGNS = [
  "NEET 2027 Counselling", "Engineering Admissions Drive", "Nursing Intake",
  "Monsoon Scholarship", "Campus Open Day", "Referral Bonus",
];

const LOST_REASONS = [
  "Budget constraints", "Chose another consultancy", "Not eligible",
  "Unreachable after repeated attempts", "Deferred to next academic year",
];

const DAY_MS = 24 * 60 * 60 * 1000;

async function main() {
  const organization = ORG_SLUG
    ? await db.organization.findUnique({ where: { slug: ORG_SLUG } })
    : await db.organization.findFirst({ orderBy: { createdAt: "asc" } });

  if (!organization) {
    throw new Error(
      ORG_SLUG
        ? `No organization found with slug "${ORG_SLUG}".`
        : "No organization exists. Run `npm run db:seed` first.",
    );
  }

  const owners = await db.user.findMany({
    where: { organizationId: organization.id, status: "ACTIVE" },
    select: { id: true, email: true },
    orderBy: { createdAt: "asc" },
  });

  if (owners.length === 0) {
    throw new Error(
      `Organization "${organization.slug}" has no active user to own the leads.`,
    );
  }

  const india = await db.country.findUnique({ where: { isoCode: "IN" } });
  const states = india
    ? await db.state.findMany({
        where: { countryId: india.id, isActive: true },
        select: { id: true },
        orderBy: { stateCode: "asc" },
      })
    : [];

  // Existing values must be avoided: (organizationId, normalizedEmail) and
  // (organizationId, normalizedPhone) are both unique per organization.
  const existing = await db.lead.findMany({
    where: { organizationId: organization.id },
    select: { normalizedEmail: true, normalizedPhone: true },
  });
  const usedEmails = new Set(
    existing.map((lead) => lead.normalizedEmail).filter(Boolean) as string[],
  );
  const usedPhones = new Set(
    existing.map((lead) => lead.normalizedPhone).filter(Boolean) as string[],
  );

  const now = Date.now();
  const rows: Array<Record<string, unknown>> = [];

  for (let index = 0; index < COUNT; index += 1) {
    const firstName = pick(FIRST_NAMES);
    const lastName = pick(LAST_NAMES);
    const name = `${firstName} ${lastName}`;

    // Suffix guarantees uniqueness even when the same name is drawn twice.
    let email = `${firstName}.${lastName}${index + 1}@example.com`.toLowerCase();
    while (usedEmails.has(normalizeLeadEmail(email)!)) email = `x${email}`;
    usedEmails.add(normalizeLeadEmail(email)!);

    let phone = `9${int(100000000, 899999999)}`;
    while (usedPhones.has(normalizeLeadPhone(phone)!)) {
      phone = `9${int(100000000, 899999999)}`;
    }
    usedPhones.add(normalizeLeadPhone(phone)!);

    const lifecycleStatus = pick(LIFECYCLE);
    const owner = pick(owners);
    const state = states.length ? pick(states) : null;
    const createdAt = new Date(now - int(0, 120) * DAY_MS);

    rows.push({
      organizationId: organization.id,
      ownerId: owner.id,
      createdById: owner.id,
      assignedToId: random() < 0.75 ? owner.id : null,
      name,
      email,
      normalizedEmail: normalizeLeadEmail(email),
      phone,
      normalizedPhone: normalizeLeadPhone(phone),
      alternatePhone: random() < 0.3 ? `8${int(100000000, 899999999)}` : null,
      parentName: `${pick(FIRST_NAMES)} ${lastName}`,
      gender: pick(GENDERS),
      dateOfBirth: new Date(
        Date.UTC(int(1998, 2008), int(0, 11), int(1, 28)),
      ),
      course: pick(COURSES),
      purpose: pick(PURPOSES),
      source: pick(SOURCES),
      campaign: pickOrNull(CAMPAIGNS, 0.4),
      lifecycleStatus,
      priority: pick(PRIORITIES),
      countryId: india?.id ?? null,
      stateId: state?.id ?? null,
      city: pick(CITIES),
      pincode: String(int(110001, 799999)),
      address: `${int(1, 250)}, ${pick(["MG Road", "Station Road", "Gandhi Nagar", "Sector 14", "Park Street"])}`,
      neetScore: random() < 0.55 ? int(180, 690) : null,
      hsScore: random() < 0.7 ? Number((50 + random() * 49).toFixed(2)) : null,
      hsPassYear: random() < 0.7 ? int(2018, 2026) : null,
      enquiryDate: createdAt,
      nextFollowUpAt:
        lifecycleStatus === "FOLLOW_UP" || lifecycleStatus === "CONTACTED"
          ? new Date(now + int(1, 21) * DAY_MS)
          : null,
      lostAt: lifecycleStatus === "LOST" ? new Date(now - int(1, 30) * DAY_MS) : null,
      lostReason: lifecycleStatus === "LOST" ? pick(LOST_REASONS) : null,
      createdAt,
      updatedAt: createdAt,
    });
  }

  const result = await db.lead.createMany({ data: rows as never, skipDuplicates: true });

  const total = await db.lead.count({ where: { organizationId: organization.id } });
  console.log(
    `Inserted ${result.count} lead(s) into "${organization.name}" (${organization.slug}). ` +
      `Organization now holds ${total} lead(s).`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });

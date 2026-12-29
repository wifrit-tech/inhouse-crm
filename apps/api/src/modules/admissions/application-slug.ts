import type { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/** "Gagan Yadav" at "Tokyo High" becomes "gagan-yadav-tokyo-high". The slug migration uses the same rules. */
export const slugify = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "") || "application";

export const nextFreeSlug = (base: string, taken: ReadonlySet<string>) => {
  let slug = base;
  for (let suffix = 2; taken.has(slug); suffix += 1) slug = `${base}-${suffix}`;
  return slug;
};

/**
 * Gives each new application of this student its page address. Call it after creating applications.
 * A slug never changes afterwards, so shared links keep working. It is an address, not a permission.
 */
export const assignApplicationSlugs = async (tx: Tx, organizationId: string, studentId: string) => {
  const missing = await tx.collegeApplication.findMany({
    where: { organizationId, studentId, slug: null },
    orderBy: [{ createdAt: "asc" }, { preference: "asc" }],
    select: { id: true, student: { select: { fullName: true } }, college: { select: { name: true } } },
  });
  if (!missing.length) return;
  // Two students with the same name must not be given the same slug at the same moment.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`application-slug:${organizationId}`}, 0))`;
  for (const { id, student, college } of missing) {
    const base = slugify(`${student.fullName} ${college.name}`);
    const similar = await tx.collegeApplication.findMany({
      where: { organizationId, slug: { startsWith: base } },
      select: { slug: true },
    });
    const slug = nextFreeSlug(base, new Set(similar.map((row) => row.slug!)));
    await tx.collegeApplication.updateMany({ where: { id, organizationId, slug: null }, data: { slug } });
  }
};

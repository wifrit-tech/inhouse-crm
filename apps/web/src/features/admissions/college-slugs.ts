import type { CollegeRecord } from "@/lib/types";

const slugify = (text: string) =>
  text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "college";

/** Readable college names for page addresses. Only the colleges this person may see are in the list. */
export function collegeSlugs(colleges: CollegeRecord[]): Map<string, string> {
  const slugs = new Map<string, string>();
  const taken = new Set<string>();
  // Sorted, so two colleges with the same name keep the same number on every screen.
  for (const { id, name } of [...colleges].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))) {
    const base = slugify(name);
    let slug = base;
    for (let suffix = 2; taken.has(slug); suffix += 1) slug = `${base}-${suffix}`;
    taken.add(slug);
    slugs.set(id, slug);
  }
  return slugs;
}

export const collegeIdForSlug = (slugs: Map<string, string>, slug: string) =>
  [...slugs].find(([, value]) => value === slug)?.[0];

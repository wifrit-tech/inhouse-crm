import { redirect } from "next/navigation";

/** The pages have their own addresses. This keeps older links and bookmarks working. */
export default async function AdmissionHardCopiesRedirect({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  redirect(`/admission-portal/hard-copies/${tab === "received" || tab === "report" ? tab : "not-received"}`);
}

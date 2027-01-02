import { redirect } from "next/navigation";

/** The pages have their own addresses. This keeps older links and bookmarks working. */
export default async function DocumentHandoverRedirect({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  redirect(`/document-handover/${tab === "history" ? "history" : "give"}`);
}

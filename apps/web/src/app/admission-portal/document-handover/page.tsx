import { redirect } from "next/navigation";

/** The pages have their own addresses. This keeps older links and bookmarks working. */
export default async function AdmissionDocumentHandoverRedirect({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const { tab } = await searchParams;
  redirect(`/admission-portal/document-handover/${tab === "history" ? "history" : "give"}`);
}

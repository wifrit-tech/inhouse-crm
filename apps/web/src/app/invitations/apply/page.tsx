import { AppShell } from "@/components/layout/AppShell";
import { Invitations } from "@/features/invitations/Invitations";
import { filtersFromLink } from "@/features/invitations/types";

/** The overview links here with a status or college already chosen. */
export default async function ApplyForInvitationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = filtersFromLink(await searchParams);
  return (
    <AppShell>
      <Invitations key={JSON.stringify(filters)} initialFilters={filters} />
    </AppShell>
  );
}

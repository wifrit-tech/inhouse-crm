import { AppShell } from "@/components/layout/AppShell";
import { SendToTranslation } from "@/features/translations/SendToTranslation";
import { filtersFromLink } from "@/features/translations/types";

/** The overview links here with a status, college or translator already chosen. */
export default async function SendToTranslationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = filtersFromLink(await searchParams);
  return (
    <AppShell>
      <SendToTranslation key={JSON.stringify(filters)} initialFilters={filters} />
    </AppShell>
  );
}

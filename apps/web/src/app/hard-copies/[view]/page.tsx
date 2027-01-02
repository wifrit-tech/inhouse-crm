import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { HardCopyPage, type HardCopyView } from "@/features/hard-copies/HardCopyPage";

const VIEWS: readonly HardCopyView[] = ["not-received", "received", "report"];

export default async function HardCopiesViewPage({ params }: { params: Promise<{ view: string }> }) {
  const asked = (await params).view, view = VIEWS.find((item) => item === asked);
  if (!view) notFound();
  return (
    <AppShell>
      <Suspense>
        <HardCopyPage key={view} view={view} />
      </Suspense>
    </AppShell>
  );
}

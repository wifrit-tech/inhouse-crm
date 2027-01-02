import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { HandoverPage, type HandoverView } from "@/features/document-handover/HandoverPage";

const VIEWS: readonly HandoverView[] = ["give", "history"];

export default async function DocumentHandoverViewPage({ params }: { params: Promise<{ view: string }> }) {
  const asked = (await params).view, view = VIEWS.find((item) => item === asked);
  if (!view) notFound();
  return (
    <AppShell>
      <Suspense>
        <HandoverPage key={view} view={view} />
      </Suspense>
    </AppShell>
  );
}

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { HardCopyPage, type HardCopyView } from "@/features/hard-copies/HardCopyPage";

const VIEWS: readonly HardCopyView[] = ["not-received", "received", "report"];

export default async function AdmissionHardCopiesViewPage({ params }: { params: Promise<{ view: string }> }) {
  const asked = (await params).view, view = VIEWS.find((item) => item === asked);
  if (!view) notFound();
  return (
    <Suspense>
      <HardCopyPage key={view} view={view} />
    </Suspense>
  );
}

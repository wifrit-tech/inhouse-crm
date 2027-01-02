import { Suspense } from "react";
import { notFound } from "next/navigation";
import { HandoverPage, type HandoverView } from "@/features/document-handover/HandoverPage";

const VIEWS: readonly HandoverView[] = ["give", "history"];

export default async function AdmissionDocumentHandoverViewPage({ params }: { params: Promise<{ view: string }> }) {
  const asked = (await params).view, view = VIEWS.find((item) => item === asked);
  if (!view) notFound();
  return (
    <Suspense>
      <HandoverPage key={view} view={view} />
    </Suspense>
  );
}

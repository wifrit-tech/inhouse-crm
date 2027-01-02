import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { HandoverPage } from "@/features/document-handover/HandoverPage";

export default function DocumentHandoverPage() {
  return (
    <AppShell>
      <Suspense>
        <HandoverPage />
      </Suspense>
    </AppShell>
  );
}

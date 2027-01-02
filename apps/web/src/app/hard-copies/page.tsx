import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { HardCopyPage } from "@/features/hard-copies/HardCopyPage";

export default function HardCopiesPage() {
  return (
    <AppShell>
      <Suspense>
        <HardCopyPage />
      </Suspense>
    </AppShell>
  );
}

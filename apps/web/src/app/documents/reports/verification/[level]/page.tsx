import { AppShell } from "@/components/layout/AppShell";
import { LevelPage } from "@/features/documents/LevelList";

export default function VerificationReportPage() {
  return (
    <AppShell>
      <LevelPage report />
    </AppShell>
  );
}

import { AppShell } from "@/components/layout/AppShell";
import { FeesReceivableList } from "@/features/consultancy/FeesReceivableList";

export default function FeesReceivablePage() {
  return (
    <AppShell>
      <FeesReceivableList />
    </AppShell>
  );
}

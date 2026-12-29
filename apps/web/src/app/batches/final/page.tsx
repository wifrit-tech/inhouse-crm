import { AppShell } from "@/components/layout/AppShell";
import { BatchStudentList } from "@/features/batches/BatchStudentList";

export default function BatchFinalPage() {
  return (
    <AppShell>
      <BatchStudentList list="final" />
    </AppShell>
  );
}

import { AppShell } from "@/components/layout/AppShell";
import { BatchStudentList } from "@/features/batches/BatchStudentList";

export default function BatchAssignedPage() {
  return (
    <AppShell>
      <BatchStudentList list="assigned" />
    </AppShell>
  );
}

import { AppShell } from "@/components/layout/AppShell";
import { CancelledStudentsList } from "@/features/consultancy/CancelledStudentsList";

export default function CancelledStudentsPage() {
  return (
    <AppShell>
      <CancelledStudentsList />
    </AppShell>
  );
}

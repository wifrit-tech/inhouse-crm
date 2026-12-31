import { AppShell } from "@/components/layout/AppShell";
import { DocumentStudentList } from "@/features/documents/DocumentStudentList";

export default function DocumentStudentsPage() {
  return (
    <AppShell>
      <DocumentStudentList />
    </AppShell>
  );
}

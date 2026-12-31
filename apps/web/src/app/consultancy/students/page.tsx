import { AppShell } from "@/components/layout/AppShell";
import { StudentConsultancyList } from "@/features/consultancy/StudentConsultancyList";

export default function StudentConsultancyPage() {
  return (
    <AppShell>
      <StudentConsultancyList />
    </AppShell>
  );
}

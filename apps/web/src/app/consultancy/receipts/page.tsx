import { AppShell } from "@/components/layout/AppShell";
import { StudentReceiptsList } from "@/features/consultancy/StudentReceiptsList";

export default function StudentReceiptsPage() {
  return (
    <AppShell>
      <StudentReceiptsList />
    </AppShell>
  );
}

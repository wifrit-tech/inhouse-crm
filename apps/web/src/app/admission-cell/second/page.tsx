import { AppShell } from "@/components/layout/AppShell";
import { AdmissionCellList } from "@/features/admission-cell/AdmissionCellList";

export default function SecondCollegeApplyPage() {
  return (
    <AppShell>
      <AdmissionCellList choice={2} />
    </AppShell>
  );
}

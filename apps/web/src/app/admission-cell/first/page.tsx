import { AppShell } from "@/components/layout/AppShell";
import { AdmissionCellList } from "@/features/admission-cell/AdmissionCellList";

export default function FirstCollegeApplyPage() {
  return (
    <AppShell>
      <AdmissionCellList choice={1} />
    </AppShell>
  );
}

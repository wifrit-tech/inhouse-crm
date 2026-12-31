import { Suspense } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { DocumentStudentList } from "@/features/documents/DocumentStudentList";

export default function StudentWiseReportPage() {
  return (
    <AppShell>
      <Suspense>
        <DocumentStudentList />
      </Suspense>
    </AppShell>
  );
}

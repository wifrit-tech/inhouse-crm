"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { StudentDocumentsScreen } from "@/features/documents/StudentDocumentsScreen";

export default function StudentDocumentsPage() {
  const { studentId } = useParams<{ studentId: string }>();
  return (
    <AppShell>
      <StudentDocumentsScreen key={studentId} studentId={studentId} />
    </AppShell>
  );
}

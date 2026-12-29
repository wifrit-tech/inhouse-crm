"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { StatementScreen } from "@/features/consultancy/StatementScreen";

export default function StatementPage() {
  const { studentId } = useParams<{ studentId: string }>();
  return (
    <AppShell>
      <StatementScreen key={studentId} studentId={studentId} />
    </AppShell>
  );
}

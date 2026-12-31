"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { StatementScreen } from "@/features/consultancy/StatementScreen";

export default function CancelledStatementPage() {
  const { studentId } = useParams<{ studentId: string }>();
  return (
    <AppShell>
      <StatementScreen key={studentId} studentId={studentId} from="cancelled" />
    </AppShell>
  );
}

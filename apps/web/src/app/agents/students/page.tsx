"use client";

import { AppShell } from "@/components/layout/AppShell";
import { AgentStudents } from "@/features/agents/AgentStudents";

export default function AgentStudentsPage() {
  return (
    <AppShell>
      <AgentStudents />
    </AppShell>
  );
}

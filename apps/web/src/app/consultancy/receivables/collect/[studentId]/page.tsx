"use client";

import { useParams } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { ConsFeeScreen } from "@/features/consultancy/ConsFeeScreen";

export default function ConsFeePage() {
  const { studentId } = useParams<{ studentId: string }>();
  return (
    <AppShell>
      <ConsFeeScreen key={studentId} studentId={studentId} />
    </AppShell>
  );
}

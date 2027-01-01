"use client";

import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { LayoutManager } from "@/features/layouts/LayoutManager";

export default function LayoutsPage() {
  return (
    <AppShell>
      <PageHeader title="Layouts" subtitle="Choose which columns the list pages show, and in which order. Nothing changes for others until you publish." />
      <LayoutManager />
    </AppShell>
  );
}

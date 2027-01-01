"use client";

import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { DropdownManager } from "@/features/dropdowns/DropdownManager";

export default function DropdownsPage() {
  return (
    <AppShell>
      <PageHeader title="Dropdowns" subtitle="The options people choose from in the lead, payment, admission and branch forms. A change shows in the forms at once, and old records keep their option." />
      <DropdownManager />
    </AppShell>
  );
}

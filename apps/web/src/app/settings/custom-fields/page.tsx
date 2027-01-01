"use client";

import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { CustomFieldManager } from "@/features/custom-fields/CustomFieldManager";

export default function CustomFieldsPage() {
  return (
    <AppShell>
      <PageHeader title="Custom Fields" subtitle="Extra fields for the lead, application and Cons Fee payment forms. Students never see them." />
      <CustomFieldManager />
    </AppShell>
  );
}

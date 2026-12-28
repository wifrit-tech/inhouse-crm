"use client";

import { PageHeader } from "@/components/layout/PageHeader";
import { AdmissionApplicationsTable } from "@/features/admissions/AdmissionApplicationsTable";

export default function AdmissionPortalApplicationsPage() {
  return <><PageHeader title="Applications" subtitle="Search and review students with applications assigned to you." /><AdmissionApplicationsTable pageSize={30} /></>;
}

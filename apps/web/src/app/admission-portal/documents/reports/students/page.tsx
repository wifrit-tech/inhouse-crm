import { Suspense } from "react";
import { DocumentStudentList } from "@/features/documents/DocumentStudentList";

export default function AdmissionStudentWiseReportPage() {
  return (
    <Suspense>
      <DocumentStudentList />
    </Suspense>
  );
}

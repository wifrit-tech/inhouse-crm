import { Suspense } from "react";
import { HandoverPage } from "@/features/document-handover/HandoverPage";

export default function AdmissionDocumentHandoverPage() {
  return (
    <Suspense>
      <HandoverPage />
    </Suspense>
  );
}

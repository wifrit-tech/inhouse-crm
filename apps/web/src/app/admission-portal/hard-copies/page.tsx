import { Suspense } from "react";
import { HardCopyPage } from "@/features/hard-copies/HardCopyPage";

export default function AdmissionHardCopiesPage() {
  return (
    <Suspense>
      <HardCopyPage />
    </Suspense>
  );
}

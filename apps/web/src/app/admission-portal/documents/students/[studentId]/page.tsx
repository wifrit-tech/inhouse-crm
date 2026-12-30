"use client";

import { useParams } from "next/navigation";
import { StudentDocumentsScreen } from "@/features/documents/StudentDocumentsScreen";

export default function AdmissionStudentDocumentsPage() {
  const { studentId } = useParams<{ studentId: string }>();
  return <StudentDocumentsScreen key={studentId} studentId={studentId} />;
}

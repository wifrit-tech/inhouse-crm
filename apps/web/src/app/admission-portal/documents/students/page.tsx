import { redirect } from "next/navigation";

/** The list of students moved to the reports. */
export default function AdmissionDocumentStudentsPage() {
  redirect("/admission-portal/documents/reports/students");
}

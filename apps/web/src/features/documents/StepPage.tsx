"use client";

import { notFound, useParams } from "next/navigation";
import { DOCUMENT_STEPS } from "@crm/shared/document-steps";
import { DocumentStudentList } from "./DocumentStudentList";

/** The list of the step in the address. */
export function StepPage() {
  const { step } = useParams<{ step: string }>();
  const known = DOCUMENT_STEPS.find(({ id }) => id === step);
  if (!known) notFound();
  return <DocumentStudentList key={known.id} step={known.id} />;
}

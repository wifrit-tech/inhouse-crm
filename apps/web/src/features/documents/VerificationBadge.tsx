import React from "react";
import { DOCUMENT_STATUS_LABELS, type DocumentStatus } from "@crm/shared/document-steps";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import type { StudentDocument } from "@/lib/types";
import { STATUS_TONE } from "./types";

export const VerificationBadge = ({ status }: { status: DocumentStatus }) => <Badge tone={STATUS_TONE[status]}>{DOCUMENT_STATUS_LABELS[status]}</Badge>;

/** For the older screens. An admission letter from staff is not verified, so it keeps its own status. */
export const DocumentBadge = ({ document }: { document: StudentDocument }) =>
  document.verification ? <VerificationBadge status={document.verification} /> : <StatusBadge status={document.status ?? undefined} />;

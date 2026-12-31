import type { BadgeTone } from "@/components/ui/Badge";
import type { RegistrationFee } from "@/features/payments/registration/registration-payment";
import type { RefundStatus } from "@/features/payments/student/student-payments";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

export const REFUND_STATUS: Record<RefundStatus, { label: string; tone: BadgeTone }> = {
  PENDING_DECISION: { label: "Pending decision", tone: "amber" },
  APPROVED: { label: "Approved for refund", tone: "sky" },
  REFUNDED: { label: "Refunded", tone: "emerald" },
  KEPT: { label: "Kept/Adjusted", tone: "slate" },
};

/** Below zero when more than the full fee was paid. Null until the full fee is added. */
interface Dues { dueNow: number | null; dueAfterRefund: number | null }
export interface RefundRow extends Dues {
  key: string;
  studentId: string;
  fullName: string;
  registrationId: string;
  counsellor: string | null;
  totalFee: number | null;
  registrationReceived: number;
  amount: number;
  /** Extra money that arrived after the decision. */
  addedSince: number | null;
  status: RefundStatus;
  /** Kept, but Accounts has not written its note yet. */
  notePending: boolean;
  decidedAt: string | null;
  recordedAt: string | null;
}
export interface RefundDecision {
  id: string;
  decision: "REFUND" | "KEEP";
  extraAmount: number;
  remark: string;
  decidedBy: string;
  decidedAt: string;
  /** Set when the Admin changed the decision later. */
  replacedAt: string | null;
  amount: number | null;
  paidOn: string | null;
  utr: string | null;
  note: string | null;
  recordedBy: string | null;
  recordedAt: string | null;
}
export interface RefundCase extends Dues {
  id: string;
  fullName: string;
  registrationId: string;
  received: number;
  registration: RegistrationFee;
  /** What a new decision would be about. */
  unsettled: number;
  totalFee: number | null;
  canDecide: boolean;
  canRecord: boolean;
  current: (Dues & Pick<RefundRow, "status" | "amount" | "notePending" | "addedSince"> & { id: string | null }) | null;
  payments: Array<{ id: string; date: string; amount: number; mode: string; reference: string | null; hasFile: boolean }>;
  history: RefundDecision[];
}
interface Total { count: number; amount: number }
export interface RefundSummary { pendingDecision: Total; approved: Total; refunded: Total; kept: Total }

const BASE = "/api/organization/consultancy/refunds";
export const refundsApi = {
  list: (query: BatchQuery) => apiRequest(BASE, { query }),
  summary: (query: BatchQuery) => apiRequest(`${BASE}/summary`, { query }),
  read: (studentId: string) => apiRequest(`${BASE}/students/${studentId}`),
  decide: (studentId: string, body: { decision: RefundDecision["decision"]; remark: string; amount: string; currentDecisionId: string | null; confirmed: boolean }) =>
    apiRequest(`${BASE}/students/${studentId}/decision`, { method: "PUT", body }),
  recordPaid: (refundId: string, { file, ...fields }: { amount: string; paidOn: string; utr: string; note: string; file: File }) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    form.append("file", file);
    return apiRequest(`${BASE}/${refundId}/paid`, { method: "POST", body: form });
  },
  recordKept: (refundId: string, note: string) => apiRequest(`${BASE}/${refundId}/kept`, { method: "POST", body: { note } }),
  /** For openBlob. */
  proofPath: (refundId: string) => `${BASE}/${refundId}/file`,
  paymentFilePath: (studentId: string, paymentId: string) => `${BASE}/students/${studentId}/payments/${paymentId}/file`,
};

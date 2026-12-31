import type { BadgeTone } from "@/components/ui/Badge";
import type { RegistrationFee } from "@/features/payments/registration/registration-payment";
import type { StudentPayment } from "@/features/payments/student/student-payments";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

export type ReceiptStatus = "PENDING" | "VERIFIED" | "REJECTED" | "RECORDED";
export const RECEIPT_STATUS: Record<ReceiptStatus, { label: string; tone: BadgeTone }> = {
  PENDING: { label: "Pending", tone: "amber" },
  VERIFIED: { label: "Verified", tone: "emerald" },
  REJECTED: { label: "Rejected", tone: "rose" },
  RECORDED: { label: "Already recorded", tone: "slate" },
};

export interface StudentReceipt {
  id: string;
  studentId: string;
  fullName: string;
  registrationId: string;
  counsellor: string | null;
  isCancelled: boolean;
  /** What the student entered. */
  amount: number;
  verifiedAmount: number | null;
  utr: string | null;
  paidOn: string | null;
  submittedAt: string;
  paidTo: string | null;
  status: ReceiptStatus;
  reason: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}
export interface ReceiptDetail extends StudentReceipt {
  canDecide: boolean;
  registration: RegistrationFee & { excess: number };
  /** What can be verified without going above the registration fee. */
  openAmount: number | null;
  fullFee: { total: number; due: number } | null;
  /** The payment that Accounts already entered for this receipt. */
  recordedAs: string | null;
  utrWarning: string | null;
  otherPayments: Array<Pick<StudentPayment, "id" | "date" | "amount" | "mode" | "reference" | "receiptNo" | "status" | "isRepeat">>;
}
interface Total { count: number; amount: number }
export interface ReceiptSummary { pending: Total; verified: Total; rejected: Total }
export type ReceiptDecision =
  | { decision: "VERIFIED"; amountPaid: string; utr: string; moneyArrived: boolean; reason?: string }
  | { decision: "REJECTED"; reason: string }
  | { decision: "RECORDED" };

const BASE = "/api/organization/consultancy/receipts";
export const receiptsApi = {
  list: (query: BatchQuery) => apiRequest(BASE, { query }),
  summary: (query: BatchQuery) => apiRequest(`${BASE}/summary`, { query }),
  detail: (id: string) => apiRequest(`${BASE}/${id}`),
  decide: (id: string, body: ReceiptDecision) => apiRequest(`${BASE}/${id}`, { method: "PATCH", body }),
  /** For ProofViewer. */
  filePath: (id: string) => `${BASE}/${id}/file`,
};

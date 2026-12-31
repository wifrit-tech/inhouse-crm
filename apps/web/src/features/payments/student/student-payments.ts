import type { BadgeTone } from "@/components/ui/Badge";
import { apiBlob, apiRequest, unwrapData } from "@/lib/api-client";
import type { RegistrationFee } from "../registration/registration-payment";

export type StudentPaymentStatus = "PENDING" | "VERIFIED" | "REJECTED" | "IN_PROGRESS" | "CHECKING" | "CHEQUE_PENDING" | "CHEQUE_BOUNCED" | "REVERSED";
export const PAYMENT_STATUS: Record<StudentPaymentStatus, { label: string; tone: BadgeTone }> = {
  PENDING: { label: "Pending", tone: "amber" },
  VERIFIED: { label: "Verified", tone: "emerald" },
  REJECTED: { label: "Rejected", tone: "rose" },
  IN_PROGRESS: { label: "Not finished", tone: "sky" },
  CHECKING: { label: "Being checked", tone: "amber" },
  CHEQUE_PENDING: { label: "Pending, cheque not cleared", tone: "amber" },
  CHEQUE_BOUNCED: { label: "Cheque bounced", tone: "rose" },
  REVERSED: { label: "Reversed", tone: "slate" },
};

export interface StudentPayment {
  id: string;
  kind: "REGISTRATION" | "CONSULTANCY";
  date: string;
  amount: number;
  /** What the student entered, when Accounts verified another amount. */
  submittedAmount: number | null;
  mode: string;
  reference: string | null;
  receiptNo: string | null;
  status: StudentPaymentStatus;
  reason: string | null;
  /** This receipt is for a payment that is already in the list. */
  isRepeat: boolean;
  files: string[];
}
export interface StudentPaymentsData {
  registration: RegistrationFee & { excess: number };
  /** Null until Accounts has added the full fee. */
  fullFee: { total: number; registration: number; paid: number; concession: number; chequesPending: number; remaining: number; excess: number } | null;
  /** `blocked` says why nothing can be sent although the button is shown. */
  receipt: { isShown: boolean; blocked: string | null };
  /** Newest first. */
  payments: StudentPayment[];
}

export const readStudentPayments = async () => unwrapData<StudentPaymentsData>(await apiRequest("/api/student/me/payments"));

export const sendReceipt = ({ file, amount, utr, paidOn }: { file: File; amount: string; utr: string; paidOn: string }) => {
  const form = new FormData();
  form.append("amount", amount);
  form.append("utr", utr);
  form.append("paidOn", paidOn);
  form.append("file", file);
  return apiRequest("/api/student/me/payments/proof", { method: "POST", body: form });
};

const EXTENSIONS: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" };
/** Saves with the right file ending, so the file opens on the student's device. */
export const downloadPaymentFile = async (path: string, name: string) => {
  const { url, contentType } = await apiBlob(`${path}?download=1`);
  const extension = EXTENSIONS[contentType.split(";")[0]!.trim()];
  const link = Object.assign(document.createElement("a"), { href: url, download: extension ? `${name}.${extension}` : name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

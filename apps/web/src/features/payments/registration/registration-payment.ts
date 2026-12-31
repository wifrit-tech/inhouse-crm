import { apiRequest, unwrapData } from "@/lib/api-client";

export type AttemptStatus = "STARTED" | "PROCESSING" | "SUBMITTED" | "PAID" | "FAILED" | "CLOSED" | "REVIEW";
export const ATTEMPT_STATUS: Record<AttemptStatus, { label: string; tone: "sky" | "amber" | "emerald" | "rose" | "slate" }> = {
  STARTED: { label: "Started", tone: "sky" },
  PROCESSING: { label: "Waiting for the bank", tone: "amber" },
  SUBMITTED: { label: "Being checked by Accounts", tone: "amber" },
  PAID: { label: "Paid", tone: "emerald" },
  FAILED: { label: "Failed", tone: "rose" },
  CLOSED: { label: "Not completed", tone: "slate" },
  REVIEW: { label: "Needs checking", tone: "amber" },
};

export interface RegistrationAttempt {
  id: string;
  amount: number;
  status: AttemptStatus;
  account: string;
  kind: "RAZORPAY" | "BANK";
  failReason: string | null;
  reference: string | null;
  createdAt: string;
  /** The student can send the UTR and receipt of this bank payment, also after it was closed. */
  acceptsProof: boolean;
  bank: { holder: string | null; bankName: string | null; accountNumber: string | null; ifsc: string | null; upiId: string | null; hasQr: boolean } | null;
  checkout: { key: string; orderId: string; amount: number; timeout: number } | null;
}
/** `paid` is after refunds of money above the fee. */
export interface RegistrationFee { limit: number; paid: number; pending: number; remaining: number; refunded: number }
export interface RegistrationPaymentData {
  formSaved: boolean;
  isCancelled: boolean;
  isComplete: boolean;
  /** An older payment link is still open and must be settled first. */
  hasOpenLink: boolean;
  fee: RegistrationFee;
  /** Newest first. */
  attempts: RegistrationAttempt[];
}

/** Unlike formatCurrency, this keeps the paise. */
export const money = (value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const BASE = "/api/student/me/registration-payment";
const send = async (path: string, body?: unknown) => unwrapData<RegistrationPaymentData>(await apiRequest(`${BASE}${path}`, { method: "POST", body }));
/** Every call returns the whole state, so the screen never has to guess what changed. */
export const registrationApi = {
  read: async () => unwrapData<RegistrationPaymentData>(await apiRequest(BASE)),
  start: (amount: number) => send("", { amount }),
  retry: (attemptId: string, option: "SAME" | "OTHER") => send(`/${attemptId}/retry`, { option }),
  fail: (attemptId: string, reason: string) => send(`/${attemptId}/fail`, { reason }),
  check: (attemptId: string) => send(`/${attemptId}/check`),
  sendProof: (attemptId: string, { file, utr, paidOn }: { file: File; utr: string; paidOn: string }) => {
    const form = new FormData();
    form.append("utr", utr);
    form.append("paidOn", paidOn);
    form.append("file", file);
    return send(`/${attemptId}/proof`, form);
  },
  /** For apiBlob. */
  qrPath: (attemptId: string) => `${BASE}/${attemptId}/qr`,
};

export interface ReceivingAccount {
  id: string;
  kind: "RAZORPAY" | "BANK";
  name: string;
  accountHolder: string | null;
  bankName: string | null;
  accountNumber: string | null;
  ifsc: string | null;
  upiId: string | null;
  dailyLimit: number | null;
  isActive: boolean;
  hasQr: boolean;
  usedToday: number;
  /** False when the server has no Razorpay keys. */
  isReady: boolean;
}
export interface PaymentAttemptRow {
  id: string;
  amount: number;
  status: AttemptStatus;
  failReason: string | null;
  reviewReason: string | null;
  reference: string | null;
  createdAt: string;
  finishedAt: string | null;
  account: { id: string; name: string; kind: "RAZORPAY" | "BANK" };
  student: { id: string; fullName: string; registrationId: string };
}
export interface PaymentAttemptList {
  attempts: PaymentAttemptRow[];
  totals: Array<{ status: AttemptStatus; count: number; amount: number }>;
  accounts: Array<{ id: string; name: string }>;
  total: number;
}

const ACCOUNTS = "/api/organization/payments";
export const receivingApi = {
  accounts: async () => unwrapData<ReceivingAccount[]>(await apiRequest(`${ACCOUNTS}/accounts`)),
  add: (body: Record<string, unknown>) => apiRequest(`${ACCOUNTS}/accounts`, { method: "POST", body }),
  change: (accountId: string, body: Record<string, unknown>) => apiRequest(`${ACCOUNTS}/accounts/${accountId}`, { method: "PATCH", body }),
  order: (accountIds: string[]) => apiRequest(`${ACCOUNTS}/accounts/order`, { method: "PUT", body: { accountIds } }),
  saveQr: (accountId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiRequest(`${ACCOUNTS}/accounts/${accountId}/qr`, { method: "PUT", body: form });
  },
  qrPath: (accountId: string) => `${ACCOUNTS}/accounts/${accountId}/qr`,
  attempts: async (query: Record<string, string | number>) => unwrapData<PaymentAttemptList>(await apiRequest(`${ACCOUNTS}/attempts`, { query })),
};

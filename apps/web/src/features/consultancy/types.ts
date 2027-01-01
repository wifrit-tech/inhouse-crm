import { apiRequest } from "@/lib/api-client";
import type { BatchQuery } from "@/lib/api";
import type { BuiltInSettings } from "@/features/custom-fields/builtInFields";
import type { CustomFieldAnswer, CustomFieldDefinition } from "@/features/custom-fields/types";
import type { FormOption } from "@/lib/types";

export type FeeStatus = "ADDED" | "PENDING" | "CANCELLED";
export const FEE_STATUS: Record<FeeStatus, { label: string; tone: "emerald" | "amber" | "rose" }> = {
  ADDED: { label: "Fee Added", tone: "emerald" },
  PENDING: { label: "Fee Pending", tone: "amber" },
  CANCELLED: { label: "Cancelled", tone: "rose" },
};

export type ReceivableStatus = "PAID" | "DUES";
export const RECEIVABLE_STATUS: Record<ReceivableStatus, { label: string; tone: "emerald" | "rose" }> = {
  PAID: { label: "Paid", tone: "emerald" },
  DUES: { label: "Dues", tone: "rose" },
};

/** Whether a cancelled student had paid anything. */
export type CancelledStatus = "PAID" | "UNPAID";
export const CANCELLED_STATUS: Record<CancelledStatus, { label: string }> = {
  PAID: { label: "Paid Something" },
  UNPAID: { label: "Nothing Paid" },
};

/** What every Consultancy list shows about a student. */
export interface ConsultancyPerson {
  studentId: string;
  registeredAt: string;
  leadId: string | null;
  source: string | null;
  counsellor: string | null;
  branch: string;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  country: string | null;
}
/** Amounts are text, exactly as the server calculated them. */
export interface ConsultancyStudent extends ConsultancyPerson {
  college: string | null;
  feeStatus: FeeStatus;
  totalFee: string | null;
  remarkCount: number;
}
export interface Receivable extends ConsultancyPerson {
  firstCollege: string | null;
  secondCollege: string | null;
  firstPaymentOn: string | null;
  totalFee: string;
  /** Part of `paid`. */
  registration: string;
  paid: string;
  concession: string;
  dues: string;
  feeStatus: ReceivableStatus;
}
/** The amounts are those at cancellation. */
export interface CancelledStudent extends ConsultancyPerson {
  cancelledAt: string;
  cancelReason: string;
  cancelledBy: string | null;
  totalFee: string | null;
  paid: string;
  concession: string;
  /** Empty when no total fee was added. */
  dues: string | null;
  feeStatus: CancelledStatus;
}
export interface CancelledSummary { total: number; paid: number; unpaid: number; receivedAmount: string; duesAmount: string }
export interface ReceivableSummary { total: number; paid: number; dues: number; totalFees: string; receivedAmount: string; duesAmount: string }
export interface StudentSummary { total: number; added: number; pending: number; cancelled: number }
export interface FeeTotals { totalFee: string | null; registration: string; paid: string; concession: string; dues: string | null;
  /** Received as cheques that are not cleared. Still part of the dues. */
  chequesPending: string;
}
export interface Ledger { id: string; name: string; bankAccount: string | null; company: string | null }
export interface ManagedLedger extends Ledger { isActive: boolean; paymentCount: number }
/** The built-in modes. Their current names, and the added modes, come with the data. */
export const PAYMENT_MODES = { CASH: "Cash", UPI: "UPI", BANK_TRANSFER: "Bank Transfer", CHEQUE: "Cheque", CARD: "Card" };
export type PaymentMode = keyof typeof PAYMENT_MODES;
export const CARD_TYPES: Record<string, string> = { DEBIT: "Debit Card", CREDIT: "Credit Card", OTHER: "Other Card" };
export type ChequeStatus = "PENDING" | "CLEARED" | "BOUNCED";
export const CHEQUE_STATUS: Record<ChequeStatus, { label: string; tone: "amber" | "emerald" | "rose" }> = {
  PENDING: { label: "Cheque pending", tone: "amber" },
  CLEARED: { label: "Cheque cleared", tone: "emerald" },
  BOUNCED: { label: "Cheque bounced", tone: "rose" },
};
/** What the Cons Fee screen shows. */
export interface PaymentFormData {
  student: Pick<ConsultancyPerson, "studentId" | "registrationId" | "fullName" | "fatherName" | "country"> & { college: string | null; hasPhoto: boolean };
  feeName: string;
  fee: FeeTotals;
  /** Why no payment can be added now. */
  blocked: { code: string; message: string } | null;
  /** Active ones only. */
  ledgers: Ledger[];
  /** Also those that are switched off. Empty in a workspace without its own list. */
  modes: FormOption[];
  /** Today in India. */
  today: string;
  /** The date and time in India, as a datetime-local field writes it. */
  now: string;
  /** The signed-in user, who usually took the payment too. */
  receivedBy: string;
  /** Extra fields an administrator added to this form, if there are any. */
  customFields?: CustomFieldDefinition[];
  /** New names and hiding of the form's own fields, if there are any. */
  builtInFields?: BuiltInSettings;
}
export interface SavedPayment { entryId: string; receiptNo: string; amount: string; concession: string | null; fileCount: number; chequeStatus: ChequeStatus | null; dues: string | null }
export interface StatementLine {
  id: string;
  type: "REGISTRATION" | "FEE" | "PAYMENT" | "CONCESSION" | "REVERSAL" | "REFUND";
  date: string;
  particulars: string;
  /** Negative when the total fee was lowered. */
  amount: string;
  /** Money received. */
  debit: string | null;
  /** Money taken back by a reversal, or refunded. */
  credit: string | null;
  /** The money received up to this line. */
  balance: string;
  narration: string | null;
  mode: PaymentMode | null;
  /** Its current name, also of a mode the workspace added. */
  modeName?: string;
  paidOnline: boolean;
  ledger: Omit<Ledger, "id"> | null;
  utr: string | null;
  transNo: string | null;
  fileCount: number;
  createdBy: string | null;
  reversedOn: string | null;
  canBeReversed: boolean;
  /** Given together with this payment, and not reversed. */
  concession: string | null;
  /** Empty on payments saved before these details existed. */
  paidAt: string | null;
  receivedBy: string | null;
  senderName: string | null;
  card: { type: string; last4: string; approvalNumber: string } | null;
  cheque: { number: string; date: string; bank: string; status: ChequeStatus; statusOn: string | null } | null;
  /** What was entered in the extra fields of the payment form, also in fields deleted since. */
  customFields?: CustomFieldAnswer[];
}
export interface Statement {
  student: PaymentFormData["student"] & { dateOfBirth: string | null; isCancelled: boolean };
  /** Dues are below zero when more than the total was received. */
  fee: FeeTotals;
  lines: StatementLine[];
}
export interface Remark { id: string; remark: string; createdAt: string; author: string }
interface NamedOption { id: string; name: string }
export interface ConsultancyReference {
  branches: NamedOption[];
  colleges: Array<NamedOption & { country: string }>;
  counsellors: NamedOption[];
  sources: NamedOption[];
}
export const EMPTY_REFERENCE: ConsultancyReference = { branches: [], colleges: [], counsellors: [], sources: [] };

export const EMPTY_FILTERS = {
  search: "",
  registeredFrom: "",
  registeredTo: "",
  branchIds: [] as string[],
  counsellorIds: [] as string[],
  countries: [] as string[],
  collegeIds: [] as string[],
  sources: [] as string[],
  feeStatus: "",
};
export type StudentFilterValues = typeof EMPTY_FILTERS;
export const filterQuery = (values: StudentFilterValues): BatchQuery =>
  Object.fromEntries(
    Object.entries(values)
      .map(([key, value]) => [key, Array.isArray(value) ? value.join(",") : value.trim()] as const)
      .filter(([, value]) => value),
  );

const BASE = "/api/organization/consultancy";
/** For saveBlob. */
const exportPath = (list: "students" | "receivables" | "cancelled") => (query: BatchQuery) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
  return `${BASE}/export/${list}?${params}`;
};
export const consultancyApi = {
  students: (query: BatchQuery) => apiRequest(`${BASE}/students`, { query }),
  studentSummary: (query: BatchQuery) => apiRequest(`${BASE}/students/summary`, { query }),
  receivables: (query: BatchQuery) => apiRequest(`${BASE}/receivables`, { query }),
  receivableSummary: (query: BatchQuery) => apiRequest(`${BASE}/receivables/summary`, { query }),
  cancelled: (query: BatchQuery) => apiRequest(`${BASE}/cancelled`, { query }),
  cancelledSummary: (query: BatchQuery) => apiRequest(`${BASE}/cancelled/summary`, { query }),
  referenceData: () => apiRequest(`${BASE}/reference-data`),
  fee: (studentId: string) => apiRequest(`${BASE}/students/${studentId}/fee`),
  setFee: (studentId: string, body: { totalFee: string; currentTotalFee: string | null; note?: string; requestId: string }) =>
    apiRequest(`${BASE}/students/${studentId}/fee`, { method: "PUT", body }),
  remarks: (studentId: string) => apiRequest(`${BASE}/students/${studentId}/remarks`),
  addRemark: (studentId: string, remark: string) => apiRequest(`${BASE}/students/${studentId}/remarks`, { method: "POST", body: { remark } }),
  ledgers: () => apiRequest(`${BASE}/ledgers`),
  addLedger: (body: { name: string; bankAccount: string; company: string }) => apiRequest(`${BASE}/ledgers`, { method: "POST", body }),
  changeLedger: (ledgerId: string, body: { name?: string; bankAccount?: string; company?: string; isActive?: boolean }) =>
    apiRequest(`${BASE}/ledgers/${ledgerId}`, { method: "PATCH", body }),
  paymentForm: (studentId: string) => apiRequest(`${BASE}/students/${studentId}/payment-form`),
  pay: (studentId: string, body: FormData) => apiRequest(`${BASE}/students/${studentId}/payments`, { method: "POST", body }),
  statement: (studentId: string) => apiRequest(`${BASE}/students/${studentId}/statement`),
  reverse: (studentId: string, entryId: string, body: { reason: string; requestId: string }) =>
    apiRequest(`${BASE}/students/${studentId}/entries/${entryId}/reversal`, { method: "POST", body }),
  setCheque: (studentId: string, entryId: string, status: "CLEARED" | "BOUNCED") =>
    apiRequest(`${BASE}/students/${studentId}/payments/${entryId}/cheque`, { method: "PATCH", body: { status } }),
  /** For apiBlob and openBlob. */
  photoPath: (studentId: string) => `${BASE}/students/${studentId}/photo`,
  paymentFilePath: (studentId: string, entryId: string, index: number) => `${BASE}/students/${studentId}/payments/${entryId}/files/${index}`,
  registrationProofPath: (paymentId: string) => `/api/organization/payments/${paymentId}/proof`,
  studentExportPath: exportPath("students"),
  receivableExportPath: exportPath("receivables"),
  cancelledExportPath: exportPath("cancelled"),
};

export const rupees = (value: string | null) =>
  value === null ? "—" : `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

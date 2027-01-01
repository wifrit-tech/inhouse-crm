import type { DocumentVerification, VerificationLevel } from "@crm/shared/document-steps";
import type { BuiltInSettings } from "@/features/custom-fields/builtInFields";
import type { CustomFieldAnswer, CustomFieldDefinition } from "@/features/custom-fields/types";

export type WorkspaceType = "SAAS" | "INTERNAL";

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  customRoleId?: string | null;
  organization: OrgSummary;
  customRole?: { id: string; name: string; code: string } | null;
}

export interface SessionInfo {
  user: AuthUser;
  permissions: Record<string, string>;
  workspaceType: WorkspaceType;
}

export interface SessionRecord {
  id: string;
  signedInAt: string;
  lastUsedAt?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  revoked?: boolean;
  current?: boolean;
}

export type CodeLabel = { code?: string | null; label?: string | null; /** Set for an added option. `code` is then the built-in one it works like. */ optionCode?: string };

/** One option of a dropdown in a form or filter. */
export interface FormOption {
  code: string;
  label: string;
  isActive: boolean;
  /** The built-in code an added option works like. */
  worksLike?: string;
}

/** An option of a lead dropdown. */
export interface LeadOption extends FormOption {
  /** Set by the CRM itself, so it has a name but cannot be chosen. */
  isAutomatic?: boolean;
}
export type LeadOptions = Record<"statuses" | "sources" | "purposes" | "followUpTypes" | "callResults" | "responses", LeadOption[]> & {
  /** The extra fields of the lead form, if there are any. */
  customFields?: CustomFieldDefinition[];
  /** New names and hiding of the form's own fields, if there are any. */
  builtInFields?: BuiltInSettings;
};

export interface NotificationItem {
  id: string;
  title?: string;
  message?: string;
  body?: string;
  type?: string;
  payload?: { message?: string; link?: string } | null;
  isRead?: boolean;
  readAt?: string | null;
  createdAt?: string;
}

export type StudentLoginChannel = "VIEW" | "COPY" | "WHATSAPP" | "EMAIL";

export interface LeadStudent {
  id: string;
  registrationId?: string | null;
  loginStatus: "NOT_SET" | "TEMPORARY" | "SET_BY_STUDENT" | "CANCELLED";
}

export interface LeadRecord {
  id: string;
  name?: string;
  fullName?: string;
  phone?: string;
  email?: string | null;
  status?: string;
  source?: string | null;
  course?: string | null;
  country?: string | null;
  state?: string | null;
  stateId?: string | null;
  sourceId?: string | null;
  lostReason?: string | null;
  campaign?: string | null;
  branchId?: string | null;
  areaName?: string | null;
  branchName?: string | null;
  youTuberName?: string | null;
  city?: string | null;
  pincode?: string | null;
  alternatePhone?: string | null;
  parentName?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  neetScore?: number | null;
  hsScore?: number | string | null;
  hsPassYear?: number | null;
  priority?: string | null;
  enquiryDate?: string | null;
  purpose?: string | null;
  purposeNote?: string | null;
  notes?: string | Array<{ content?: string }> | null;
  assignedToId?: string | null;
  assignedTo?: { id: string; name: string; email?: string } | null;
  /** Options the workspace added. `status`, `source` and `purpose` are then the built-in ones they work like. */
  statusOption?: { code: string; label: string };
  sourceOption?: { code: string; label: string };
  purposeOption?: { code: string; label: string };
  /** Only in the lead detail, not in lists. */
  studentProfiles?: LeadStudent[];
  assignments?: Array<{
    id: string;
    createdAt?: string;
    fromEmployee?: { name?: string } | null;
    toEmployee?: { name?: string } | null;
    assigner?: { name?: string } | null;
    reason?: string | null;
  }>;
  nextFollowUpAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** Only in INTERNAL workspaces, and only for users who may view clashes. */
  clashCount?: number;
  lastClashAt?: string | null;
  /** Only in INTERNAL workspaces, and only in the lead detail. */
  reminders?: LeadReminder[];
  /** Extra fields of the lead form. Like the reminders, and only when there are any. */
  customFields?: CustomFieldAnswer[];
}

export interface LeadReminder {
  id: string;
  remindAt: string;
  note?: string | null;
  /** Empty until the person who added it has been notified. */
  notifiedAt?: string | null;
  createdBy?: { id: string; name: string } | null;
}

export type LeadClashChannel = "MANUAL" | "CSV_IMPORT" | "META" | "GOOGLE" | "WHATSAPP" | "WEBSITE";

/** Who created a clashed lead. All empty when an old lead has no stored creator. */
export interface LeadCreator {
  id: string;
  createdAt?: string;
  createdBy?: { id: string; name: string } | null;
  /** The integration that created the lead, if one did. */
  createdVia?: string | null;
  assignedTo?: { id: string; name: string } | null;
}

/** A row of the Clash Leads page. */
export interface ClashLeadRecord extends LeadRecord {
  createdBy?: LeadCreator["createdBy"];
  createdVia?: string | null;
  latestAttempt?: LeadClashAttempt | null;
}

/** The four cards of the Lead Report. Every lead belongs to exactly one. */
export type LeadReportStatus = "FOLLOW_UP" | "UNTOUCHED" | "REGISTERED" | "CANCELLED";

export interface LeadReportRow {
  id: string;
  counsellor: string | null;
  source: string | null;
  branch: string | null;
  name: string;
  fatherName: string | null;
  phone: string | null;
  country: string | null;
  state: string | null;
  createdAt: string;
  status: LeadReportStatus;
  /** The lead's own status, such as CONTACTED. */
  leadStatus: string;
  /** The added status, when the lead has one. */
  statusOption?: { code: string; label: string };
}

export interface LeadReportData {
  items: LeadReportRow[];
  total: number;
  summary: { total: number; followUp: number; untouched: number; registered: number; cancelled: number };
}

export type LeadReportOptions = Record<"sources" | "branches" | "counsellors" | "states", Array<{ id: string; name: string }>>;

/** One blocked attempt to add a lead that already exists. */
export interface LeadClashAttempt {
  id: string;
  channel: LeadClashChannel;
  matchedField: "PHONE" | "EMAIL" | "PHONE_AND_EMAIL";
  submitted?: { name?: string; phone?: string; email?: string; course?: string; campaign?: string } | null;
  createdAt: string;
  /** Empty for integrations. */
  attemptedBy?: { id: string; name: string } | null;
}

export interface FollowUpRecord {
  id: string;
  leadId: string;
  type?: string;
  status?: string;
  callOutcome?: string | null;
  outcomeReason?: string | null;
  leadResponse?: string | null;
  notes?: string | null;
  scheduledAt?: string;
  isOverdue?: boolean;
  lead?: { id: string; name?: string; phone?: string; status?: string };
  employee?: { id: string; name?: string };
  createdAt?: string;
}

export interface ActivityRecord {
  id: string;
  type?: string;
  action?: string;
  description?: string;
  notes?: string;
  metadata?: Record<string, unknown> | null;
  actor?: { id?: string; name?: string; email?: string };
  createdBy?: { name?: string };
  createdAt?: string;
}

export interface AdmissionApplication {
  id: string;
  /** Readable name used in page addresses. */
  slug?: string | null;
  studentId?: string;
  collegeId?: string;
  assignedToId?: string | null;
  status?: CodeLabel | string;
  examStatus?: CodeLabel | string;
  examAt?: string | null;
  examResult?: string | null;
  examType?: { id: string; code?: string; label?: string } | null;
  examMode?: { id: string; code?: string; label?: string } | null;
  examTypeId?: string | null;
  examModeId?: string | null;
  result?: string | null;
  remarks?: string | null;
  invitationStatus?: CodeLabel | string | null;
  invitationFileUrl?: string | null;
  /** The day the student may enter the country. */
  invitationEntryDate?: string | null;
  visaStatus?: CodeLabel | string | null;
  visaFileUrl?: string | null;
  /** Null until the visa is received and has its entry date. */
  visa?: VisaCountdown | null;
  letterUrl?: string | null;
  letterReceivedAt?: string | null;
  staffLetters?: Array<{ id: string; fileName?: string; createdAt?: string; uploadedBy?: { name: string } | null; fileUrl: string }>;
  hasUnplacedLetter?: boolean;
  preference?: number;
  canEditCollege?: boolean;
  /** Extra fields an administrator added, if there are any. */
  customFields?: CustomFieldAnswer[];
  canEditCustomFields?: boolean;
  /** New names and hiding of the CRM's own fields, if there are any. */
  builtInFields?: BuiltInSettings;
  college?: { id: string; name: string; city?: string; country?: string };
  assignedTo?: { id: string; name: string; email?: string } | null;
  assignee?: { id: string; name: string; email?: string } | null;
  /** While nobody is assigned, these officers can all open and update it. */
  eligibleOfficers?: Array<{ id: string; name: string }>;
  student?: StudentDetail;
  dropdowns?: Record<"application-status" | "exam-status" | "invitation-status" | "visa-status" | "flight-ticket-status", FormOption[]>;
  examTypes?: LookupItem[];
  examModes?: LookupItem[];
  histories?: Array<Record<string, unknown>>;
  assignmentHistory?: Array<Record<string, unknown>>;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdmissionStudentGroup {
  student: Pick<StudentDetail, "id" | "fullName" | "registrationId" | "phone" | "documents">;
  applications: Array<Pick<AdmissionApplication, "id" | "slug" | "preference" | "updatedAt" | "status" | "examStatus" | "college" | "assignedTo" | "eligibleOfficers">>;
}

export interface AdmissionPortalDetail {
  student: StudentDetail;
  applications: AdmissionApplication[];
  flightTicketLastUpdated?: { at: string; by?: { id: string; name: string } | null } | null;
}

export interface StudentDocument {
  id: string;
  fileName?: string;
  sizeBytes?: number | null;
  kind?: string;
  version?: number;
  docType?: { id?: string; code?: string; name?: string; label?: string } | string | null;
  status?: { code?: string; label?: string } | string | null;
  rejectReason?: string | null;
  /** Where the two verifications stand. Empty for an admission letter from staff. */
  verification?: DocumentVerification | null;
  /** The level that rejected the file. */
  rejectedLevel?: VerificationLevel | null;
  /** When a newer file took its place. */
  replacedAt?: string | null;
  reason?: string | null;
  fileUrl?: string | null;
  uploadedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  uploadedById?: string | null;
  reviewedById?: string | null;
  reviewedAt?: string | null;
  uploadedBy?: { id: string; name: string } | null;
  reviewedBy?: { id: string; name: string } | null;
}

export interface PaymentLink {
  id: string;
  amount: number;
  status: "CREATING" | "ACTIVE" | "PAID" | "EXPIRED" | "CANCELLED" | "FAILED" | "REVIEW";
  shortUrl: string | null;
  expiresAt: string;
}

export interface StudentDetail {
  paymentLink?: PaymentLink | null;
  /** The whole registration fee is verified. */
  registrationPaid?: boolean;
  registrationFee?: { limit: number; paid: number; pending: number; remaining: number };
  id: string;
  firstName?: string;
  middleName?: string | null;
  lastName?: string | null;
  fullName?: string;
  name?: string;
  fatherName?: string | null;
  fatherMobile?: string | null;
  motherName?: string | null;
  motherMobile?: string | null;
  hsPassYear?: number | null;
  hsMarks?: number | string | null;
  neetScore?: number | null;
  phone?: string;
  email?: string | null;
  dob?: string | null;
  gender?: string | null;
  address?: string | null;
  district?: string | null;
  pinCode?: string | null;
  status?: CodeLabel | string | null;
  cancelledAt?: string | null;
  registrationCancelled?: boolean;
  registrationId?: string | null;
  airline?: string | null;
  flightNumber?: string | null;
  fromAirport?: string | null;
  toAirport?: string | null;
  departureAt?: string | null;
  ticketRef?: string | null;
  ticketStatus?: CodeLabel | string | null;
  flightTicketUrl?: string | null;
  flightTicket?: {
    airline?: string | null;
    flightNumber?: string | null;
    fromAirport?: string | null;
    toAirport?: string | null;
    departureAt?: string | null;
    ticketRef?: string | null;
    reference?: string | null;
    status?: CodeLabel | string | null;
    fileUrl?: string | null;
  } | null;
  batch?: { id?: string; batchNo?: string | null; name?: string | null; destination?: string | null; departureDate?: string; status?: CodeLabel | string | null } | null;
  documents?: StudentDocument[];
  payments?: PaymentRecord[];
  colleges?: CollegeRecord[];
  agent?: AgentRecord | null;
  assignedEmployee?: { id: string; name: string; email?: string } | null;
  agentAdmissionAssignee?: {
    id: string;
    name: string;
    email?: string;
    role?: string;
    status?: string;
  } | null;
  branch?: { id?: string; branchName?: string; name?: string } | null;
  state?: { id?: string; name?: string } | string | null;
  createdAt?: string;
}

export interface StudentPortalPreference {
  id: string;
  preference?: number;
  collegeId?: string;
  college?: { id: string; name: string; city?: string; country?: string } | null;
  status?: CodeLabel | string | null;
  /** True once the application was sent to the college, even if it was put on hold later. */
  isSubmitted?: boolean;
  examStatus?: CodeLabel | string | null;
  invitationStatus?: CodeLabel | string | null;
  visaStatus?: CodeLabel | string | null;
  letterFileUrl?: string | null;
  hasLetter?: boolean;
  invitationFileUrl?: string | null;
  hasInvitationFile?: boolean;
  visaFileUrl?: string | null;
  hasVisaFile?: boolean;
}

/** Worked out by the API for today in India. */
export interface VisaCountdown {
  entryDate: string;
  daysPassed: number;
  daysLeft: number;
  /** The last day the student may fly. */
  flyBy: string;
  flownOn: string | null;
  canFly: boolean;
  /** Entry date and days left, ready to show. */
  text: string;
}

export type StudentUpdateType = "PAYMENT" | "APPLICATION" | "DOCUMENT" | "EXAM" | "INVITATION" | "VISA" | "BATCH" | "FLIGHT" | "GENERAL";

export interface StudentUpdateItem {
  id: string;
  type: StudentUpdateType;
  title: string;
  description: string;
  status: string | null;
  /** The name of an admission status. */
  statusLabel?: string;
  createdAt: string;
  unread: boolean;
  /** A page of the student portal. */
  link?: string;
}

export interface BatchRecord {
  id: string;
  batchNo: string | null;
  name: string;
  destination: string | null;
  /** Shown as Batch Date. */
  departureDate: string;
  /** Null means no limit. */
  capacity: number | null;
  flyStatus: "FLY" | "NOT_FLY";
  collegeId: string | null;
  college: string | null;
  /** Who Manage. It is only a name and gives no permission. */
  managedById: string | null;
  managedBy: string | null;
  studentCount: number;
}

export interface StudentPortalData {
  isStudent: boolean;
  profile?: StudentDetail | null;
  colleges?: CollegeRecord[];
  preferences?: StudentPortalPreference[];
  documents?: StudentDocument[];
  payments?: PaymentRecord[];
  documentTypes?: Array<{
    id: string;
    code?: string;
    label: string;
    isRequired?: boolean;
  }>;
  counsellor?: { id?: string; name?: string } | null;
  registrationConfirmed?: boolean;
  paymentLink?: PaymentLink | null;
}

export interface AgentRecord {
  id: string;
  name: string;
  company: string;
  handledBy: string;
  countryId?: string | null;
  collegeId?: string | null;
  isActive?: boolean;
  country?: { id: string; name: string } | null;
  college?: { id: string; name: string } | null;
  _count?: { students?: number };
  studentCount?: number;
}

export interface PaymentRecord {
  id: string;
  studentId?: string;
  amount?: number | string;
  amountPaid?: number | string;
  stage?: string;
  status?: string;
  utr?: string | null;
  paidOn?: string | null;
  hasProof?: boolean;
  paidOnline?: boolean;
  /** The receiving account of a payment from the student's Payment section. */
  receivedIn?: string | null;
  proofUrl?: string | null;
  remarks?: string | null;
  reason?: string | null;
  student?: {
    id?: string;
    name?: string;
    fullName?: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
  };
  createdAt?: string;
  submittedAt?: string;
}

export interface OnlinePaymentRecord {
  studentName: string;
  registrationId: string;
  amount: number;
  status: string;
  paidAt: string | null;
  method: string | null;
  razorpayPaymentId: string | null;
  razorpayLinkId: string | null;
  razorpayOrderId: string | null;
  bankReference: string | null;
  createdBy: string | null;
  razorpayReachable: boolean;
}

export interface CollegeRecord {
  id: string;
  name: string;
  code?: string | null;
  city?: string;
  country?: string;
  countryId?: string | null;
  isActive?: boolean;
}

export interface BranchRecord {
  id: string;
  branchNumber: number;
  branchName: string;
  stateId: string;
  contactNumber?: string | null;
  openingDate?: string | null;
  branchTypeId?: string | null;
  branchType?: { id: string; label: string } | null;
  city?: string | null;
  address?: string | null;
  pincode?: string | null;
  managerId?: string | null;
  isActive?: boolean;
  state?: { id: string; name: string };
  manager?: { id: string; name: string } | null;
  areas?: Array<{
    id?: string;
    name: string;
    aliases?: string[];
    pincodes?: string[];
    values?: Array<{
      kind?: string;
      displayValue?: string;
      normalizedValue?: string;
    }>;
  }>;
}

export interface BranchReferenceData {
  states: Array<{ id: string; name: string }>;
  employees: Array<{ id: string; name: string }>;
  branchTypes: Array<{ id: string; label: string }>;
}

export interface EmployeeRecord {
  id: string;
  name: string;
  email: string;
  role: string;
  customRole?: { id: string; name: string; code: string } | null;
  status: string;
  assignedCollegeCount?: number;
}

/** An employee in Employee Management. INTERNAL workspaces only. */
export interface ManagedEmployee {
  id: string;
  employeeNumber: number | null;
  designation: string | null;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  customRole: { id: string; name: string } | null;
  status: "ACTIVE" | "DISABLED" | "INVITED";
  branches: Array<{ id: string; name: string }>;
  canEdit: boolean;
  /** Status, password and deletion. */
  canControl: boolean;
  /** The superior. For information only. */
  manager: { id: string; name: string } | null;
  /** True when the login details can be emailed again. */
  canSendLogin: boolean;
  /** Only for the Organization Admin. False means the password must be reset before it can be viewed. */
  passwordSaved?: boolean;
}

export interface EmployeeOptions {
  roles: string[];
  customRoles: Array<{ id: string; name: string }>;
  /** `value` is `role:<built-in role>` or `custom:<custom role ID>`. `scopes` leaves out what the department may not do. */
  departments: Array<{ value: string; name: string; scopes: Record<string, string> }>;
  /** The widest access the signed-in user may give for each permission. */
  permissions: Array<{ permission: string; scope: string }>;
  superiors: Array<{ id: string; name: string; designation: string | null }>;
  branches: Array<{ id: string; name: string }>;
  /** False when the server has no key for saved passwords. */
  canViewPasswords: boolean;
}

export interface EmployeeSummary {
  employee: Omit<ManagedEmployee, "canEdit" | "canControl" | "canSendLogin" | "passwordSaved" | "manager" | "customRole"> & { customRole: { name: string } | null; createdAt: string };
  /** Empty when the viewer may not see every lead. */
  leads: { total: number; byStatus: Record<string, number> } | null;
  followUps: { pending: number; dueToday: number; overdue: number; completed: number } | null;
}

export interface BuiltInRolePermissions {
  role: string;
  permissions: Array<{ permission: string; scope: string }>;
}

export interface FieldBindingRecord {
  fieldKey: string;
  category: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RoleRecord {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  active?: boolean;
  grants?: Array<{
    permission: string;
    scope: "ALL" | "TEAM" | "SELF" | "NONE";
  }>;
}

export interface LookupItem {
  id: string;
  category?: string;
  code?: string;
  label: string;
  name?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface PlatformOrg {
  id: string;
  name: string;
  slug: string;
  workspaceType: WorkspaceType;
  status: "ACTIVE" | "SUSPENDED";
  createdAt?: string;
}

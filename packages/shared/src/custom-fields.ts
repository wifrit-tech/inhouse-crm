import { z } from "zod";

/** The forms of an INTERNAL workspace that can have extra fields. The key is part of the API address. */
export const CUSTOM_FIELD_FORMS = {
  lead: {
    form: "LEAD",
    label: "Lead",
    /** Names the form already uses, here or in the record's details. An extra field cannot repeat one. */
    builtInNames: [
      "Full Name", "Name", "Phone", "Phone Number", "Alternate Phone", "Email", "Email Address", "Lead Source", "Source", "Purpose", "Purpose Note",
      "Status", "State", "Course", "Course / Program", "Campaign", "Area", "City", "Area / City", "Pincode", "Lost Reason", "Notes", "Assigned To",
      "Parent Name", "Date of Birth", "Gender", "Address", "NEET Score", "H.S. Score", "H.S. Pass Year", "Enquiry Date", "Branch", "YouTuber", "Created",
    ],
  },
  application: {
    form: "APPLICATION",
    label: "Application",
    builtInNames: [
      "Application Status", "Status", "Remarks", "Officer", "Assign Officer", "College", "Registration ID", "Phone", "Email",
      "Exam Type", "Exam Mode", "Exam Status", "Exam Date", "Exam Result", "Result", "Admission Letter", "Invitation Status", "Invitation Letter", "May Enter From",
      "Visa Status", "Visa", "Entry Date", "Batch", "Airline", "Flight Number", "From Airport", "To Airport", "Departure Date & Time",
      "Ticket Reference / PNR", "Ticket Status",
    ],
  },
  "consultancy-payment": {
    form: "CONSULTANCY_PAYMENT",
    label: "Cons Fee Payment",
    builtInNames: [
      "Fee Name", "Current Due Amount", "Pay Amount", "Amount", "Rest Amount Concession", "Payment Date and Time", "Select Mode", "Payment Mode",
      "Ledger Name", "Ledger", "Sender's Name", "UTR", "UTR No.", "Reference / UTR No.", "Card Type", "Last 4 Digits of the Card", "Approval No.",
      "Cheque No.", "Date on the Cheque", "Bank of the Cheque", "Payment Taken By", "Narration", "File", "Files",
    ],
  },
} as const;
export type CustomFieldFormKey = keyof typeof CUSTOM_FIELD_FORMS;
export type CustomFieldForm = (typeof CUSTOM_FIELD_FORMS)[CustomFieldFormKey]["form"];
export const CUSTOM_FIELD_FORM_KEYS = Object.keys(CUSTOM_FIELD_FORMS) as CustomFieldFormKey[];

export const CUSTOM_FIELD_TYPES = ["TEXT", "NUMBER", "DATE", "DROPDOWN", "CHECKBOX"] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

/** Fields that are shown. A hidden one does not count. */
export const MAX_CUSTOM_FIELDS = 30;
export const MAX_CUSTOM_FIELD_OPTIONS = 100;
export const MAX_CUSTOM_TEXT = 500;

/** What a form sends: the field's ID and its value as text. Empty text or null clears the value. */
export const customFieldAnswersSchema = z
  .record(z.string().min(1).max(64), z.string().max(4000).nullable(), "The extra fields could not be read. Refresh the page and try again.")
  .refine((answers) => Object.keys(answers).length <= 200, "The extra fields could not be read. Refresh the page and try again.");
export type CustomFieldAnswers = z.output<typeof customFieldAnswersSchema>;

export type CustomFieldOption = { id: string; label: string; isActive: boolean };

const isRealDay = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
};

/** The value as it is saved, or the reason it is refused. `text` is not empty. */
export const readCustomFieldValue = (
  field: { label: string; type: CustomFieldType; options: CustomFieldOption[] },
  text: string,
): { value: string } | { problem: string } => {
  const problem = (reason: string) => ({ problem: `${field.label}: ${reason}` });
  switch (field.type) {
    case "TEXT":
      return text.length <= MAX_CUSTOM_TEXT ? { value: text } : problem(`Use at most ${MAX_CUSTOM_TEXT} characters.`);
    case "NUMBER": {
      if (!/^-?\d{1,12}(\.\d{1,4})?$/.test(text)) return problem("Enter a number, with at most 12 digits and 4 decimals.");
      const short = text.replace(/^(-?)0+(?=\d)/, "$1");
      const value = short.includes(".") ? short.replace(/\.?0+$/, "") : short;
      return { value: value === "-0" ? "0" : value };
    }
    case "DATE":
      return isRealDay(text) ? { value: text } : problem("Enter a real date.");
    case "DROPDOWN":
      return field.options.some(({ id, isActive }) => id === text && isActive)
        ? { value: text } : problem("This option can no longer be chosen. Refresh the page and choose another one.");
    case "CHECKBOX":
      return text === "YES" || text === "NO" ? { value: text } : problem("Choose Yes or No.");
  }
};

export type BuiltInField = {
  key: string;
  /** The original name. Two fields of the application are called "Remarks", so the settings show the part of the form too. */
  label: string;
  section?: string;
  /** Other names of this field. No other field can take them, but this one can. */
  aliases?: readonly string[];
  canRename: boolean;
  /** Why the field cannot be hidden. Exactly one of this and `hideEffect` is set. */
  neededFor?: string;
  /** What hiding changes, for the question before it. The texts use the current names of the other fields. */
  hideEffect?: (nameOf: (key: string) => string, isHidden: (key: string) => boolean) => string;
  /** The help text of the CRM is a safety note, so an own one is shown below it and never replaces it. */
  keepsHint?: true;
};
const FILE_NOTE = "It is an upload button, and its name shows the limits for the file.";
const TICKET_NOTE = "A flight ticket cannot be saved without it.";

/**
 * The CRM's own fields on the three forms, in the order of the form. Renaming and hiding change only the form: columns, API
 * names, imports, exports and reports stay, and a hidden field keeps every saved value.
 */
export const BUILT_IN_FIELDS: Record<CustomFieldFormKey, readonly BuiltInField[]> = {
  lead: [
    { key: "name", label: "Full Name", aliases: ["Name"], canRename: true, neededFor: "It is required, and every list and registration uses it." },
    { key: "phone", label: "Phone Number", aliases: ["Phone"], canRename: true, neededFor: "Calls, WhatsApp and the check for duplicates need it." },
    { key: "email", label: "Email Address", aliases: ["Email"], canRename: true, neededFor: "A student cannot be registered without it." },
    { key: "source", label: "Lead Source", aliases: ["Source"], canRename: true, neededFor: "Without it every new lead would count as Manual." },
    { key: "purpose", label: "Purpose", canRename: true, neededFor: "A lead cannot be saved without it." },
    { key: "status", label: "Status", canRename: true, neededFor: "Follow-ups and reports depend on it." },
    {
      key: "state", label: "State", canRename: true,
      hideEffect: () => "New leads from this form will have no state, and the Lead Report will show it empty. A student registered from such a lead gets the state of the branch.",
    },
    {
      key: "course", label: "Course / Program", aliases: ["Course"], canRename: true,
      hideEffect: () => "New leads from this form will have no course. Documents reports will show it empty, and their Course filter will not find them.",
    },
    { key: "campaign", label: "Campaign", canRename: true, hideEffect: () => "New leads from this form will have no campaign, and the lead export will show it empty." },
    {
      key: "area", label: "Area / City", aliases: ["Area", "City"], canRename: true,
      hideEffect: (nameOf, isHidden) => isHidden("pincode")
        ? "New leads from this form will no longer be matched to a branch."
        : `New leads from this form will be matched to a branch and counsellor only by ${nameOf("pincode")}.`,
    },
    {
      key: "pincode", label: "Pincode", canRename: true,
      hideEffect: (nameOf, isHidden) => isHidden("area")
        ? "New leads from this form will no longer be matched to a branch."
        : `New leads from this form will be matched to a branch and counsellor only by ${nameOf("area")}.`,
    },
    { key: "purposeNote", label: "Purpose Note", canRename: true, neededFor: "It is required when the purpose is Other." },
    { key: "lostReason", label: "Lost Reason", canRename: true, neededFor: "It is required when a lead is marked as lost." },
  ],
  application: [
    { key: "status", section: "Status", label: "Application Status", canRename: true, neededFor: "The whole admission process follows it." },
    { key: "statusRemarks", section: "Status", label: "Remarks", canRename: true, neededFor: "It is required when an application is rejected." },
    { key: "examType", section: "Exam / Interview", label: "Exam Type", canRename: true, neededFor: "The exam rules depend on it." },
    { key: "examMode", section: "Exam / Interview", label: "Exam Mode", canRename: true, neededFor: "It is required for a scheduled exam." },
    { key: "examStatus", section: "Exam / Interview", label: "Exam Status", canRename: true, neededFor: "The exam rules depend on it." },
    { key: "examAt", section: "Exam / Interview", label: "Exam Date & Time", aliases: ["Exam Date"], canRename: true, neededFor: "It is required for a scheduled exam." },
    {
      key: "examResult", section: "Exam / Interview", label: "Exam Result", aliases: ["Result"], canRename: true,
      hideEffect: () => "No new result can be entered, so the message to the student will say that the result is not set.",
    },
    { key: "examRemarks", section: "Exam / Interview", label: "Remarks", canRename: true, hideEffect: () => "Nobody can add or change these remarks until you restore the field." },
    { key: "invitationStatus", section: "Invitation Letter", label: "Invitation Status", canRename: true, neededFor: "The visa step opens with it." },
    { key: "invitationEntryDate", section: "Invitation Letter", label: "May Enter From", canRename: true, hideEffect: () => "The batch export will show it empty for new applications." },
    { key: "visaStatus", section: "Visa", label: "Visa Status", aliases: ["Visa"], canRename: true, neededFor: "The visa countdown, its alerts and the luggage depend on it." },
    { key: "visaEntryDate", section: "Visa", label: "Visa Entry Date", aliases: ["Entry Date"], canRename: true, keepsHint: true, neededFor: "The visa countdown, its alerts and the luggage depend on it." },
    { key: "airline", section: "Flight Ticket", label: "Airline", canRename: true, neededFor: TICKET_NOTE },
    { key: "flightNumber", section: "Flight Ticket", label: "Flight Number", canRename: true, neededFor: TICKET_NOTE },
    { key: "fromAirport", section: "Flight Ticket", label: "From Airport", canRename: true, neededFor: TICKET_NOTE },
    { key: "toAirport", section: "Flight Ticket", label: "To Airport", canRename: true, neededFor: TICKET_NOTE },
    { key: "departureAt", section: "Flight Ticket", label: "Departure Date & Time", canRename: true, neededFor: TICKET_NOTE },
    { key: "ticketRef", section: "Flight Ticket", label: "Ticket Reference / PNR", canRename: true, neededFor: TICKET_NOTE },
    { key: "ticketStatus", section: "Flight Ticket", label: "Ticket Status", canRename: true, neededFor: "Batches depend on it." },
    { key: "letterFile", section: "Files", label: "Admission Letter File", canRename: false, neededFor: FILE_NOTE },
    { key: "invitationFile", section: "Files", label: "Invitation File", canRename: false, neededFor: FILE_NOTE },
    { key: "visaFile", section: "Files", label: "Visa File", canRename: false, neededFor: FILE_NOTE },
    { key: "ticketFile", section: "Files", label: "Ticket File", canRename: false, neededFor: FILE_NOTE },
    { key: "batch", section: "Actions", label: "Batch", canRename: false, neededFor: "It is an action, not a field to fill in." },
    { key: "officer", section: "Actions", label: "Assign Officer", canRename: false, neededFor: "It is an action, not a field to fill in." },
    { key: "targetCollege", section: "Actions", label: "New Target College", canRename: false, neededFor: "It is an action, not a field to fill in." },
  ],
  "consultancy-payment": [
    { key: "feeName", label: "Fee Name", canRename: true, hideEffect: () => "It always shows the same name, so payments work as before." },
    { key: "dues", label: "Current Due Amount", canRename: true, neededFor: "Whoever takes the money must see what is still due." },
    { key: "amount", label: "Pay Amount", aliases: ["Amount"], canRename: true, neededFor: "The accounts are calculated from it." },
    { key: "concession", label: "Rest Amount Concession", canRename: true, hideEffect: () => "Nobody can give a concession until you restore it. Earlier concessions stay as they are." },
    { key: "paidAt", label: "Payment Date and Time", canRename: true, neededFor: "The accounts are calculated from it." },
    { key: "mode", label: "Select Mode", aliases: ["Payment Mode", "Mode"], canRename: true, neededFor: "It decides which details are needed." },
    { key: "ledgerId", label: "Ledger Name", aliases: ["Ledger"], canRename: true, neededFor: "The accounts are calculated from it." },
    { key: "senderName", label: "Sender's Name", canRename: true, neededFor: "It is required for a bank transfer." },
    { key: "utr", label: "Reference / UTR No.", aliases: ["UTR", "UTR No."], canRename: true, neededFor: "It stops the same payment from being saved twice." },
    { key: "cardType", label: "Card Type", canRename: true, neededFor: "It is required for a card payment." },
    { key: "cardLast4", label: "Last 4 Digits of the Card", canRename: true, keepsHint: true, neededFor: "It is required for a card payment." },
    { key: "approvalNumber", label: "Approval No.", canRename: true, neededFor: "It is required for a card payment." },
    { key: "chequeNumber", label: "Cheque No.", canRename: true, neededFor: "It is required for a cheque." },
    { key: "chequeDate", label: "Date on the Cheque", canRename: true, neededFor: "It is required for a cheque." },
    { key: "chequeBank", label: "Bank of the Cheque", canRename: true, neededFor: "It is required for a cheque." },
    { key: "receivedBy", label: "Payment Taken By", canRename: true, neededFor: "It is required, and the receipt shows it." },
    { key: "files", label: "File", aliases: ["Files"], canRename: false, neededFor: "Its name changes with the payment mode, and only cash can be saved without a file." },
    { key: "narration", label: "Narration", canRename: true, neededFor: "It is required, and the statement shows it." },
  ],
};

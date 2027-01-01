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

/**
 * Settings > Layouts: which columns the list pages of an INTERNAL workspace show, and in which order. It has no imports,
 * because the API and the web app use different Zod versions.
 *
 * Hiding a column only tidies the page. It is not a permission: the list still sends what it always sent.
 */
export type LayoutColumn = {
  /** The key of the column on the page. */
  key: string;
  label: string;
  /** Who the row is about, and its buttons. They can be moved but never hidden. */
  fixed?: true;
  /** The columns of the export file that belong to this one. Without it, the column has the same key in the file. */
  exportKeys?: readonly string[];
};
type Page = {
  label: string;
  path: string;
  /** The page has a # column. It always comes first and is not in the list. */
  hasNumbers?: true;
  /** The form whose custom fields can be columns here. */
  customForm?: "LEAD" | "APPLICATION";
  /** The export leaves out the hidden columns. */
  hasExport?: true;
  /** In the original order. */
  columns: readonly LayoutColumn[];
};
const counsellor = { key: "counsellor", label: "Counsellor" }, branch = { key: "branch", label: "Branch" }, country = { key: "country", label: "Country" };
const phone = { key: "phone", label: "Mobile No" }, leadId = { key: "leadId", label: "Lead ID" }, fatherName = { key: "fatherName", label: "Father Name" };
const registeredAt = { key: "registeredAt", label: "Reg. Date" }, registrationId = { key: "registrationId", label: "Student ID" };
const fullName = { key: "fullName", label: "Student Name", fixed: true } as const;

/** The only list of the pages and their columns. A new column of one of these pages belongs here too. */
export const PAGE_LAYOUTS = {
  leads: {
    label: "Leads", path: "/leads", customForm: "LEAD",
    columns: [
      { key: "name", label: "Lead", fixed: true }, { key: "phone", label: "Phone" }, { key: "source", label: "Source" }, { key: "state", label: "State" },
      { key: "status", label: "Status" }, { key: "assigned", label: "Counsellor" }, { key: "created", label: "Created" },
    ],
  },
  applications: {
    label: "Applications", path: "/admissions/applications", customForm: "APPLICATION",
    columns: [
      { key: "student", label: "Student", fixed: true }, { key: "college", label: "College" }, { key: "status", label: "Status" }, { key: "exam", label: "Exam" },
      { key: "assignee", label: "Officer" }, { key: "created", label: "Updated" }, { key: "actions", label: "Actions", fixed: true },
    ],
  },
  "exam-interview": {
    label: "Exam / Interview", path: "/admissions/exam-interview", customForm: "APPLICATION",
    columns: [
      { key: "student", label: "Student", fixed: true }, { key: "registrationId", label: "Registration ID" }, { key: "phone", label: "Phone" }, { key: "college", label: "College" },
      { key: "status", label: "Status" }, { key: "exam", label: "Exam / Interview" }, { key: "assignee", label: "Officer" }, { key: "updated", label: "Updated" },
      { key: "actions", label: "Actions", fixed: true },
    ],
  },
  students: {
    label: "Students", path: "/students",
    columns: [{ key: "name", label: "Student", fixed: true }, { key: "phone", label: "Phone" }, { key: "status", label: "Status" }, { key: "created", label: "Registered" }],
  },
  payments: {
    label: "Payments", path: "/payments",
    columns: [
      { key: "id", label: "Payment ID" }, { key: "student", label: "Student", fixed: true }, { key: "stage", label: "Stage" }, { key: "amount", label: "Amount" },
      { key: "date", label: "Submitted" }, { key: "status", label: "Status" }, { key: "action", label: "Review", fixed: true },
    ],
  },
  "student-consultancy": {
    label: "Student Consultancy List", path: "/consultancy/students", hasNumbers: true, hasExport: true,
    columns: [
      registeredAt, leadId, { key: "source", label: "Lead Source" }, counsellor, branch, registrationId, fullName, fatherName, phone, country,
      { key: "college", label: "University/College" }, { key: "totalFee", label: "Total Fee" }, { key: "feeStatus", label: "Status" }, { key: "actions", label: "Actions", fixed: true },
    ],
  },
  "fees-receivable": {
    label: "Fees Receivable", path: "/consultancy/receivables", hasNumbers: true, hasExport: true,
    columns: [
      branch, counsellor, { key: "source", label: "Source" }, leadId, fullName, phone, { key: "firstPaymentOn", label: "First Payment Date" }, country,
      { key: "firstCollege", label: "1st College" }, { key: "secondCollege", label: "2nd College" }, { key: "totalFee", label: "Total Fees" },
      // The page shows the concession below the paid amount, and the file has a column for each.
      { key: "paid", label: "Paid", exportKeys: ["paid", "concession"] },
      { key: "dues", label: "Dues" }, { key: "feeStatus", label: "Status" }, { key: "actions", label: "Actions", fixed: true },
    ],
  },
  "student-receipts": {
    label: "Student Receipts", path: "/consultancy/receipts",
    columns: [
      { key: "submittedAt", label: "Sent On" }, { key: "student", label: "Student", fixed: true }, { key: "amount", label: "Amount" }, { key: "utr", label: "UTR" },
      { key: "paidOn", label: "Paid On" }, { key: "paidTo", label: "Paid To" }, counsellor, { key: "status", label: "Status" }, { key: "actions", label: "Receipt", fixed: true },
    ],
  },
  refunds: {
    label: "Refunds", path: "/consultancy/refunds",
    columns: [
      { key: "student", label: "Student", fixed: true }, { key: "totalFee", label: "Total Fee" }, { key: "paid", label: "Registration Paid" }, { key: "amount", label: "Extra Amount" },
      { key: "dueNow", label: "Due Now" }, { key: "dueAfter", label: "Due After Refund" }, { key: "status", label: "Status" }, { key: "actions", label: "Action", fixed: true },
    ],
  },
  "cancelled-students": {
    label: "Cancelled Students", path: "/consultancy/cancelled", hasNumbers: true, hasExport: true,
    columns: [
      { key: "cancelledAt", label: "Cancel Date" }, registrationId, fullName, { key: "cancelReason", label: "Reason" }, { key: "cancelledBy", label: "Cancelled By" },
      { key: "totalFee", label: "Total Fee" }, { key: "paid", label: "Amount Paid" }, { key: "concession", label: "Concession" }, { key: "dues", label: "Dues" },
      { key: "actions", label: "Statement", fixed: true }, phone, registeredAt, fatherName, counsellor, branch, country,
    ],
  },
} as const satisfies Record<string, Page>;
export type LayoutPageKey = keyof typeof PAGE_LAYOUTS;
export const LAYOUT_PAGE_KEYS = Object.keys(PAGE_LAYOUTS) as LayoutPageKey[];
export const layoutPage = (key: LayoutPageKey): Page => PAGE_LAYOUTS[key];

const FIELD_PREFIX = "field:";
/** The column key of a custom field. */
export const fieldColumnKey = (fieldId: string) => `${FIELD_PREFIX}${fieldId}`;
export const fieldIdOf = (key: string): string | null => (key.startsWith(FIELD_PREFIX) ? key.slice(FIELD_PREFIX.length) : null);

/** What is saved: every column in its place. */
export type SavedColumn = { key: string; shown: boolean };
/** What a list page receives. Without it, or when it cannot be read, the page shows its original columns. */
export type ListLayout = {
  /** The shown columns in order. */
  order: string[];
  /** The CRM's own columns that are hidden. A column that is in neither list is newer than the layout and is shown. */
  hidden: string[];
  /** The custom fields in `order`. */
  fields: Array<{ id: string; label: string; type: string; options: Array<{ id: string; label: string; isActive: boolean }> }>;
};

/** Puts each of `all` that `wanted` does not have behind the one it originally follows. */
export const mergeOrder = (all: readonly string[], wanted: readonly string[]): string[] => {
  const result = [...new Set(wanted)];
  all.forEach((key, index) => {
    if (result.includes(key)) return;
    const before = all.slice(0, index).reverse().find((item) => result.includes(item));
    result.splice(before === undefined ? 0 : result.indexOf(before) + 1, 0, key);
  });
  return result;
};

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isListLayout = (value: unknown): value is ListLayout => {
  const layout = value as Partial<ListLayout> | null;
  return typeof layout === "object" && layout !== null && isTexts(layout.order) && isTexts(layout.hidden) && Array.isArray(layout.fields)
    && layout.fields.every((field) => typeof field?.id === "string" && typeof field.label === "string" && typeof field.type === "string" && Array.isArray(field.options)
      && field.options.every((option) => typeof option?.id === "string" && typeof option.label === "string"));
};

/**
 * The columns a page shows. `columns` are the ones this user may see, so a layout can never add one of the CRM's own.
 * A layout that is missing or damaged changes nothing.
 */
export const arrangeColumns = <C extends { key: string }>(
  page: LayoutPageKey,
  columns: C[],
  layout: unknown,
  fieldColumn: (field: ListLayout["fields"][number]) => C,
): C[] => {
  if (!isListLayout(layout)) return columns;
  const fixed = new Set(["#", ...layoutPage(page).columns.filter((column) => column.fixed).map(({ key }) => key)]);
  const own = columns.filter(({ key }) => fixed.has(key) || !layout.hidden.includes(key));
  const all = new Map(own.map((column) => [column.key, column]));
  for (const field of layout.fields) all.set(fieldColumnKey(field.id), fieldColumn(field));
  const order = mergeOrder(own.map(({ key }) => key), layout.order.filter((key) => key !== "#" && all.has(key)));
  return [...order.filter((key) => key === "#"), ...order.filter((key) => key !== "#")].map((key) => all.get(key)!);
};

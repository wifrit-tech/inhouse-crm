/** API documentation of the Consultancy module. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const reply = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
});
const body = (schema: Json, example: unknown) => ({ required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, ...schema }, example } } });
const path = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "path", required: true, description, schema });
const studentId = path("studentId", "Student ID.");
const LEDGER_FIELDS = Object.fromEntries(["name", "bankAccount", "company"].map((name) => [name, { type: "string", maxLength: 120 }]));
const LEDGER_EXISTS = { "409": { description: "A ledger with this name and bank account already exists." } };

const filters = (statuses: string[]) => [
  query("search", "Lead ID, student ID, student or father's name, or mobile."),
  ...["registeredFrom", "registeredTo"].map((name) => query(name, "Inclusive registration date in India.", { type: "string", format: "date" })),
  ...["branchIds", "counsellorIds", "countries", "collegeIds", "sources"].map((name) => query(name, "Comma-separated values from the reference data.")),
  query("feeStatus", "Fee status.", { type: "string", enum: statuses }),
  query("sort", "Column key."),
  query("order", "Sort direction.", { type: "string", enum: ["asc", "desc"] }),
];
const FILTERS = filters(["ADDED", "PENDING", "CANCELLED"]), RECEIVABLE_FILTERS = filters(["PAID", "DUES"]), CANCELLED_FILTERS = filters(["PAID", "UNPAID"]);
const exportParameters = (fields: Json[]) => [
  { ...query("format", "File type.", { type: "string", enum: ["xlsx", "csv", "pdf"] }), required: true },
  query("columns", "Comma-separated column keys. All columns when left out."),
  ...fields,
];
const EXPORT_REPLIES = { "200": { description: "The file, with every row that matches the filters." }, "413": { description: "More than 5000 rows match." } };
const PAGE = [
  query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
  query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
];

const operation = (summary: string, action: string, extra: Json = {}, responses: Json = {}, page = "consultancy:students") => ({
  summary,
  description: `INTERNAL workspaces only. Needs ${page}${action ? ` and ${action}` : ""}. Counsellors reach only students whose lead is assigned to them.`,
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    "200": reply("Done."),
    "400": { description: "The filters or fields are not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The permission is missing, or the workspace is not INTERNAL." },
    ...responses,
  },
});
const NOT_FOUND = { "404": { description: "The student was not found, or belongs to another counsellor." } };
const base = "/api/organization/consultancy", RECEIVABLES = "consultancy:receivables", CANCELLED = "consultancy:cancelled";
const RECEIPTS = "consultancy:verify-receipts or payments:verify", receiptId = path("paymentId", "Receipt ID.");
const RECEIPT_NOT_FOUND = { "404": { description: "The receipt was not found, or belongs to a student of another counsellor." } };
const REFUNDS = "payments:write", refundId = path("refundId", "Decision ID.");
const REFUND_NOT_FOUND = { "404": { description: "The student or decision was not found, belongs to another counsellor, or the registration is cancelled." } };
const STATEMENT_PAGES = `${RECEIVABLES}, or ${CANCELLED} for cancelled students only,`;

export const consultancyPaths: Record<string, Record<string, unknown>> = {
  [`${base}/students`]: { get: operation("Student consultancy list: students whose registration fee is complete, or who already have a consultancy fee", "", { parameters: [...FILTERS, ...PAGE] }) },
  [`${base}/students/summary`]: { get: operation("Card totals for the same filters, without feeStatus", "", { parameters: FILTERS }) },
  [`${base}/reference-data`]: { get: operation("Names for the filters", "", {}, {}, "consultancy:students, consultancy:receivables or consultancy:cancelled") },
  [`${base}/export/students`]: {
    get: operation("Export the student list", "consultancy:export", { parameters: exportParameters(FILTERS) }, EXPORT_REPLIES),
  },
  [`${base}/receivables`]: {
    get: operation("Fees receivable: active students whose total fee was added", "", { parameters: [...RECEIVABLE_FILTERS, ...PAGE] }, {}, RECEIVABLES),
  },
  [`${base}/receivables/summary`]: {
    get: operation("Card totals in students and rupees for the same filters, without feeStatus", "", { parameters: RECEIVABLE_FILTERS }, {}, RECEIVABLES),
  },
  [`${base}/export/receivables`]: {
    get: operation("Export the fees receivable", "consultancy:export", { parameters: exportParameters(RECEIVABLE_FILTERS) }, EXPORT_REPLIES, RECEIVABLES),
  },
  [`${base}/cancelled`]: {
    get: operation("Students cancelled after registration, with the amounts at cancellation", "", { parameters: [...CANCELLED_FILTERS, ...PAGE] }, {}, CANCELLED),
  },
  [`${base}/cancelled/summary`]: {
    get: operation("Card totals in students and rupees for the same filters, without feeStatus", "", { parameters: CANCELLED_FILTERS }, {}, CANCELLED),
  },
  [`${base}/export/cancelled`]: {
    get: operation("Export the cancelled students", "consultancy:export", { parameters: exportParameters(CANCELLED_FILTERS) }, EXPORT_REPLIES, CANCELLED),
  },
  [`${base}/students/{studentId}/fee`]: {
    get: operation("Total fee, received amounts and dues", "consultancy:edit-fee", { parameters: [studentId] }, NOT_FOUND),
    put: operation("Add or change the total fee", "consultancy:edit-fee", {
      parameters: [studentId],
      requestBody: body({
        required: ["totalFee", "currentTotalFee", "requestId"],
        properties: {
          totalFee: { type: "string", description: "Includes the registration fee." },
          currentTotalFee: { type: "string", nullable: true, description: "The total before this change, or null." },
          note: { type: "string", maxLength: 500 },
          requestId: { type: "string", format: "uuid", description: "One per opened form. Sending it again saves nothing new." },
        },
      }, { totalFee: "90000.00", currentTotalFee: null, requestId: "2f1c1f0e-5d0c-4c39-9a53-0f6f1f3f7d11" }),
    }, { ...NOT_FOUND, "409": { description: "The student is cancelled, the fee changed meanwhile, it is below the amount already received or on pending cheques, or the registration fee is not complete." } }),
  },
  [`${base}/ledgers`]: {
    get: operation("Every ledger, with the number of its payments", "consultancy:manage-ledgers", {}, {}, RECEIVABLES),
    post: operation("Add a ledger", "consultancy:manage-ledgers", { requestBody: body({ required: ["name"], properties: LEDGER_FIELDS }, { name: "Main account", bankAccount: "Example Bank 0000", company: "Example Company" }) }, { "201": reply("Ledger added."), ...LEDGER_EXISTS }, RECEIVABLES),
  },
  [`${base}/ledgers/{ledgerId}`]: {
    patch: operation("Edit, deactivate or activate a ledger. Ledgers are never deleted", "consultancy:manage-ledgers", {
      parameters: [path("ledgerId", "Ledger ID.")],
      requestBody: body({ minProperties: 1, properties: { ...LEDGER_FIELDS, isActive: { type: "boolean", description: "An inactive ledger takes no new payments." } } }, { isActive: false }),
    }, { "404": { description: "The ledger was not found." }, ...LEDGER_EXISTS }, RECEIVABLES),
  },
  [`${base}/students/{studentId}/payment-form`]: {
    get: operation("Student details, fee totals, active ledgers, payment modes and the reason no payment can be added, if any", "consultancy:collect", { parameters: [studentId] }, NOT_FOUND, RECEIVABLES),
  },
  [`${base}/students/{studentId}/photo`]: {
    get: operation("The student's photo", "consultancy:collect or consultancy:statement", { parameters: [studentId] }, { "200": { description: "The image." }, "404": { description: "The student was not found or has no photo." } }, STATEMENT_PAGES),
  },
  [`${base}/students/{studentId}/payments`]: {
    post: operation("Save a received payment, and optionally give the rest as a concession", "consultancy:collect, and consultancy:concession for restAsConcession", {
      parameters: [studentId],
      requestBody: { required: true, content: { "multipart/form-data": { schema: {
        type: "object",
        additionalProperties: false,
        required: ["paidAt", "amount", "ledgerId", "mode", "receivedBy", "narration", "currentDues", "requestId"],
        properties: {
          paidAt: { type: "string", example: "2026-12-30T15:45", description: "Date and time in India, not in the future." },
          amount: { type: "string", description: "Not more than the dues." },
          restAsConcession: { type: "string", enum: ["true", "false"], default: "false" },
          ledgerId: { type: "string", description: "An active ledger." },
          mode: { type: "string", enum: ["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CARD"] },
          modeOption: { type: "string", description: "Code of a payment mode the workspace added. mode must be the built-in one it works like." },
          receivedBy: { type: "string", maxLength: 120, description: "Who took the payment. The signed-in user is saved as well." },
          narration: { type: "string", maxLength: 500 },
          utr: { type: "string", maxLength: 100, description: "UPI and BANK_TRANSFER only, required there. Can be used once." },
          senderName: { type: "string", maxLength: 120, description: "BANK_TRANSFER only, required there." },
          cardType: { type: "string", enum: ["CREDIT", "DEBIT", "OTHER"], description: "CARD only, required there, as are the next two." },
          cardLast4: { type: "string", pattern: "^\\d{4}$", description: "Only the last 4 digits. A full card number is refused." },
          approvalNumber: { type: "string", maxLength: 12 },
          chequeNumber: { type: "string", description: "CHEQUE only, required there, as are the next two." },
          chequeDate: { type: "string", format: "date" },
          chequeBank: { type: "string", maxLength: 120 },
          currentDues: { type: "string", description: "The dues the form showed." },
          requestId: { type: "string", format: "uuid", description: "One per opened form. Sending it again saves nothing new." },
          customFields: { type: "string", description: "The extra fields of the form, as a JSON object of field ID and value. payment-form lists them. A required one must be filled in." },
          files: { type: "array", maxItems: 5, description: "PDF, JPG or PNG, up to 200 KB each. At least one unless the mode is CASH. Stored privately.", items: { type: "string", format: "binary" } },
        },
      } } } },
    }, {
      ...NOT_FOUND,
      "201": reply("Payment saved, with its receipt number. A cheque lowers the dues only after it is cleared."),
      "409": { description: "The amount is above the dues, the dues changed, the UTR, cheque or card approval was used, the ledger is not active, or the student cannot take a payment now." },
      "413": { description: "A file is larger than 200 KB." },
      "415": { description: "A file is not a PDF, JPG or PNG." },
    }, RECEIVABLES),
  },
  [`${base}/students/{studentId}/payments/{entryId}/cheque`]: {
    patch: operation("Mark a pending cheque as cleared or bounced", "consultancy:collect", {
      parameters: [studentId, path("entryId", "Payment ID.")],
      requestBody: body({ required: ["status"], properties: { status: { type: "string", enum: ["CLEARED", "BOUNCED"] } } }, { status: "CLEARED" }),
    }, {
      "404": { description: "The student or cheque was not found." },
      "409": { description: "The cheque was already decided or reversed, the registration is cancelled, or less is due than the cheque." },
    }, RECEIVABLES),
  },
  [`${base}/students/{studentId}/statement`]: {
    get: operation("Student details, fee totals and every statement line with its running balance", "consultancy:statement", { parameters: [studentId] }, NOT_FOUND, STATEMENT_PAGES),
  },
  [`${base}/students/{studentId}/entries/{entryId}/reversal`]: {
    post: operation("Reverse a payment or concession. The entry stays, and a reversal line is added", "consultancy:statement and consultancy:reverse", {
      parameters: [studentId, path("entryId", "Payment or concession ID.")],
      requestBody: body({
        required: ["reason", "requestId"],
        properties: { reason: { type: "string", maxLength: 500 }, requestId: { type: "string", format: "uuid", description: "One per opened form. Sending it again saves nothing new." } },
      }, { reason: "Entered for the wrong student.", requestId: "2f1c1f0e-5d0c-4c39-9a53-0f6f1f3f7d11" }),
    }, {
      "201": reply("Entry reversed. Returns the new fee totals."),
      "404": { description: "The student or entry was not found, or the entry cannot be reversed." },
      "409": { description: "The entry is already reversed, is a bounced cheque, or the registration is cancelled." },
    }, RECEIVABLES),
  },
  [`${base}/students/{studentId}/payments/{entryId}/files/{index}`]: {
    get: operation("A file of a payment", "consultancy:statement", {
      parameters: [studentId, path("entryId", "Payment ID."), path("index", "File position, starting at 0.", { type: "integer", minimum: 0, maximum: 4 })],
    }, { "200": { description: "The file." }, "404": { description: "The student or file was not found." } }, STATEMENT_PAGES),
  },
  [`${base}/receipts`]: {
    get: operation("Student Receipts: every receipt that a student sent without Razorpay, newest first", "", {
      parameters: [query("search", "Student name, student ID, mobile or UTR."), query("status", "Status. VERIFIED includes receipts that were already recorded.", { type: "string", enum: ["PENDING", "VERIFIED", "REJECTED"] }), ...PAGE],
    }, {}, RECEIPTS),
  },
  [`${base}/receipts/summary`]: { get: operation("Number and amount of pending, verified and rejected receipts", "", { parameters: [query("search", "As in the list.")] }, {}, RECEIPTS) },
  [`${base}/receipts/{paymentId}`]: {
    get: operation("A receipt with the student's fee totals, other payments and warnings", "", { parameters: [receiptId] }, RECEIPT_NOT_FOUND, RECEIPTS),
    patch: operation("Verify a receipt, reject it, or close it because Accounts already entered the payment. The Organization Admin cannot do this", "", {
      parameters: [receiptId],
      requestBody: body({
        required: ["decision"],
        properties: {
          decision: { type: "string", enum: ["VERIFIED", "REJECTED", "RECORDED"] },
          amountPaid: { type: "string", description: "Received rupees, for VERIFIED." },
          utr: { type: "string", maxLength: 100, description: "For VERIFIED." },
          moneyArrived: { type: "boolean", description: "The money is in the bank statement. Needed, with a reason, above the registration fee." },
          reason: { type: "string", maxLength: 500, description: "Needed for REJECTED, for a different amount, and above the registration fee. The student sees it only for REJECTED." },
        },
      }, { decision: "VERIFIED", amountPaid: "5000", utr: "412345678901" }),
    }, { ...RECEIPT_NOT_FOUND, "409": { description: "Already checked, the UTR is used, the confirmation is missing, no recorded payment matches, or the registration is cancelled." } }, RECEIPTS),
  },
  [`${base}/receipts/{paymentId}/file`]: { get: operation("The file of a receipt", "", { parameters: [receiptId] }, { "200": { description: "The file." }, ...RECEIPT_NOT_FOUND }, RECEIPTS) },
  [`${base}/refunds`]: {
    get: operation("Refunds: active students with registration money above the fee, calculated live, with what is due now and after a refund", "", {
      parameters: [query("search", "Student name, student ID or mobile."), query("status", "Status.", { type: "string", enum: ["PENDING_DECISION", "APPROVED", "REFUNDED", "KEPT"] }), ...PAGE],
    }, {}, REFUNDS),
  },
  [`${base}/refunds/summary`]: { get: operation("Number and amount in each status", "", { parameters: [query("search", "As in the list.")] }, {}, REFUNDS) },
  [`${base}/refunds/students/{studentId}`]: { get: operation("The extra amount of a student, the payments it comes from and every decision", "", { parameters: [studentId] }, REFUND_NOT_FOUND, REFUNDS) },
  [`${base}/refunds/students/{studentId}/payments/{paymentId}/file`]: {
    get: operation("The proof of a registration payment of this student", "", { parameters: [studentId, path("paymentId", "Payment ID.")] }, { "200": { description: "The file." }, ...REFUND_NOT_FOUND }, REFUNDS),
  },
  [`${base}/refunds/students/{studentId}/decision`]: {
    put: operation("Decide about the extra amount, or change the decision until Accounts records it. Organization Admin only. No money moves", "", {
      parameters: [studentId],
      requestBody: body({
        required: ["decision", "remark", "amount", "currentDecisionId"],
        properties: {
          decision: { type: "string", enum: ["REFUND", "KEEP"] },
          remark: { type: "string", maxLength: 500, description: "Only staff see it." },
          amount: { type: "string", description: "The extra amount that the form showed." },
          currentDecisionId: { type: "string", nullable: true, description: "The open decision that the form showed, or null." },
          confirmed: { type: "boolean", default: false, description: "Needed for REFUND, after seeing what will be due." },
        },
      }, { decision: "REFUND", remark: "The student asked for it.", amount: "6254", currentDecisionId: null, confirmed: true }),
    }, { ...REFUND_NOT_FOUND, "409": { description: "The refund is not confirmed, or the amount or decision changed meanwhile." } }, REFUNDS),
  },
  [`${base}/refunds/{refundId}/paid`]: {
    post: operation("Record a refund that was already paid. The Organization Admin cannot do this. It sends no money and cannot be undone", "", {
      parameters: [refundId],
      requestBody: { required: true, content: { "multipart/form-data": { schema: {
        type: "object",
        additionalProperties: false,
        required: ["amount", "paidOn", "utr", "note", "file"],
        properties: {
          amount: { type: "string", description: "Not more than the approved extra amount." },
          paidOn: { type: "string", format: "date", description: "Not in the future." },
          utr: { type: "string", maxLength: 100, description: "Of the refund. Can be used once." },
          note: { type: "string", maxLength: 500, description: "Only staff see it." },
          file: { type: "string", format: "binary", description: "PDF, JPG or PNG, up to 2 MB. The student can see it." },
        },
      } } } },
    }, { ...REFUND_NOT_FOUND, "409": { description: "Already recorded, changed by the Admin, above the extra amount, or the UTR is used." }, "413": { description: "The file is larger than 2 MB." }, "415": { description: "The file is not a PDF, JPG or PNG." } }, REFUNDS),
  },
  [`${base}/refunds/{refundId}/kept`]: {
    post: operation("Add the note of Accounts to a Keep decision. The Organization Admin cannot do this", "", {
      parameters: [refundId],
      requestBody: body({ required: ["note"], properties: { note: { type: "string", maxLength: 500 } } }, { note: "Counted in the full fee." }),
    }, { ...REFUND_NOT_FOUND, "409": { description: "Already recorded, or changed by the Admin." } }, REFUNDS),
  },
  [`${base}/refunds/{refundId}/file`]: { get: operation("The proof of a refund", "", { parameters: [refundId] }, { "200": { description: "The file." }, ...REFUND_NOT_FOUND }, REFUNDS) },
  [`${base}/students/{studentId}/remarks`]: {
    get: operation("Remarks about a student", "consultancy:remarks", { parameters: [studentId] }, NOT_FOUND),
    post: operation("Add a remark", "consultancy:remarks", { parameters: [studentId], requestBody: body({ required: ["remark"], properties: { remark: { type: "string", maxLength: 1000 } } }, { remark: "Will pay next week." }) }, { ...NOT_FOUND, "201": reply("Remark added.") }),
  },
};

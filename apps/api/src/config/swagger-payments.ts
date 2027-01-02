/** API documentation of the registration payment and its receiving accounts. swagger.ts adds it to the published document. */
type Json = Record<string, unknown>;

const reply = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, message: { type: "string" }, data: {}, meta: { type: "object" } } } } },
});
const image = { "200": { description: "The image." }, "404": { description: "There is no QR code." } };
const path = (name: string, description: string) => ({ name, in: "path", required: true, description, schema: { type: "string" } });
const query = (name: string, description: string, schema: Json = { type: "string" }) => ({ name, in: "query", description, schema });
const json = (required: string[], properties: Json) => ({ required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required, properties } } } });
const form = (required: string[], properties: Json) => ({ required: true, content: { "multipart/form-data": { schema: { type: "object", additionalProperties: false, required, properties } } } });

const operation = (description: string) => (summary: string, extra: Json = {}, responses: Json = {}) => ({
  summary,
  description,
  security: [{ cookieAuth: [] }],
  ...extra,
  responses: {
    "200": reply("Done."),
    "400": { description: "A field is not valid." },
    "401": { description: "The session has ended." },
    "403": { description: "The permission is missing, or the workspace is not INTERNAL." },
    ...responses,
  },
});
const student = operation("Student session in an INTERNAL workspace. Every reply except the QR code is the whole payment state: the fee (limit, paid, pending, remaining) and all attempts, newest first. The server decides every result.");
const accounts = operation("INTERNAL workspaces only. Needs payments:write.");

const attemptId = path("attemptId", "Payment attempt ID."), accountId = path("accountId", "Receiving account ID.");
const file = { type: "string", format: "binary" };
const day = { type: "string", format: "date" };
const NOT_FOUND = { "404": { description: "Not found in this workspace, or it belongs to another student." } };
const LIMITED = { "429": { description: "More than 12 requests in a minute." } };
const CANNOT_PAY = { "409": { description: "The form is not saved, the registration is cancelled, another payment or an old payment link is open, the amount is above what remains, or no account has room today." }, ...LIMITED };
const ACCOUNT_FIELDS: Json = {
  ...Object.fromEntries(["name", "accountHolder", "bankName", "accountNumber", "ifsc", "upiId"].map((name) => [name, { type: "string" }])),
  dailyLimit: { type: "number", description: "Rupees per day in India. Pending payments count." },
  isActive: { type: "boolean" },
};
const EXISTS = { "409": { description: "This bank account or UPI ID is already in the list." } };
const ownFile = { "200": { description: "The file." }, "404": { description: "There is no such file, or it belongs to another student." } };
const download = query("download", "1 saves the file instead of showing it.", { type: "string", enum: ["1"] });
const page = operation("Student session in an INTERNAL workspace. Only the student's own payments and files are returned.");
const mine = "/api/student/me/registration-payment", own = "/api/student/me/payments", base = "/api/organization/payments";

export const paymentPaths: Record<string, Record<string, unknown>> = {
  [mine]: {
    get: student("Registration fee, attempts and what the student can do now"),
    post: student("Start a payment for any part of the fee. The server chooses the account", { requestBody: json(["amount"], { amount: { type: "number", minimum: 1, maximum: 20000 } }) }, CANNOT_PAY),
  },
  [`${mine}/{attemptId}/retry`]: {
    post: student("Try the latest failed payment again. OTHER leaves out every account that already failed", { parameters: [attemptId], requestBody: json(["option"], { option: { type: "string", enum: ["SAME", "OTHER"] } }) }, { ...NOT_FOUND, ...CANNOT_PAY }),
  },
  [`${mine}/{attemptId}/fail`]: {
    post: student("Report that the payment failed. An online payment is first checked with Razorpay", { parameters: [attemptId], requestBody: json([], { reason: { type: "string", maxLength: 300 } }) }, { ...NOT_FOUND, "409": { description: "The bank has not confirmed the payment yet, or its state changed." }, ...LIMITED }),
  },
  [`${mine}/{attemptId}/check`]: { post: student("Read the result of an online payment from Razorpay", { parameters: [attemptId] }, { ...NOT_FOUND, ...LIMITED }) },
  [`${mine}/{attemptId}/proof`]: {
    post: student("Send the UTR and receipt of a bank or UPI payment. It counts as paid after Accounts verifies it", {
      parameters: [attemptId],
      requestBody: form(["utr", "paidOn", "file"], { utr: { type: "string", maxLength: 100 }, paidOn: { ...day, description: "Today in India or earlier." }, file: { ...file, description: "PDF, JPG or PNG, up to 2 MB." } }),
    }, { ...NOT_FOUND, "409": { description: "The UTR was used before, or this payment takes no details any more." }, "413": { description: "The file is too large." }, "415": { description: "The file is not a PDF, JPG or PNG." }, ...LIMITED }),
  },
  [`${mine}/{attemptId}/qr`]: { get: student("QR code of the account of an open payment", { parameters: [attemptId] }, image) },

  [own]: { get: page("The Payments page: totals of the registration fee and the full fee, and every payment with its status and files, newest first. A rejection has its reason. Staff names and notes are never returned") },
  [`${own}/proof`]: {
    post: page("Send a receipt for the unpaid part of the registration fee. It counts as paid after Accounts verifies it", {
      requestBody: form(["amount", "utr", "paidOn", "file"], { amount: { type: "string", description: "Rupees, at most two decimals." }, utr: { type: "string", maxLength: 100 }, paidOn: { ...day, description: "Today in India or earlier." }, file: { ...file, description: "PDF, JPG or PNG, up to 2 MB." } }),
    }, { "201": reply("Receipt saved. The same receipt sent twice within a minute is saved once."), "409": { description: "The fee is fully verified, the amount is above what remains, the UTR was used before, the form is not saved, or the registration is cancelled." }, "413": { description: "The file is too large." }, "415": { description: "The file is not a PDF, JPG or PNG." } }),
  },
  [`${own}/{paymentId}/proof`]: { get: page("Receipt of an own registration payment", { parameters: [path("paymentId", "Payment ID."), download] }, ownFile) },
  [`${own}/{paymentId}/online-details`]: {
    get: page("Time, method, bank reference and Razorpay payment ID of an own online payment. Razorpay has 5 seconds to answer; after that only the saved details are returned and razorpayReachable is false", { parameters: [path("paymentId", "Payment ID.")] }, { "404": { description: "This is not an online payment, or it belongs to another student." }, "429": { description: "More than 30 requests in a minute." } }),
  },
  [`${own}/consultancy/{entryId}/files/{index}`]: { get: page("File of an own payment that Accounts recorded. Files of a reversed payment are not available", { parameters: [path("entryId", "Payment entry ID."), path("index", "File number, from 0."), download] }, ownFile) },
  [`${own}/refunds/{refundId}/proof`]: { get: page("Proof of an own refund, once Accounts has recorded it", { parameters: [path("refundId", "Refund ID."), download] }, ownFile) },

  [`${base}/attempts`]: {
    get: accounts("Every attempt to pay the registration fee, with totals per status", {
      parameters: [
        query("search", "Student name, registration ID, mobile, or reference."),
        query("status", "Status.", { type: "string", enum: ["STARTED", "PROCESSING", "SUBMITTED", "PAID", "FAILED", "CLOSED", "REVIEW"] }),
        query("accountId", "Receiving account ID."),
        query("from", "First day, in India.", day),
        query("to", "Last day, in India.", day),
        query("page", "Page number.", { type: "integer", minimum: 1, default: 1 }),
        query("pageSize", "Rows per page.", { type: "integer", minimum: 1, maximum: 100, default: 20 }),
      ],
    }),
  },
  [`${base}/accounts`]: {
    get: accounts("Razorpay and the bank or UPI accounts in their order, with the amount used today"),
    post: accounts("Add a bank or UPI account", { requestBody: json(["name"], ACCOUNT_FIELDS) }, { "201": reply("Account added."), ...EXISTS }),
  },
  [`${base}/accounts/order`]: {
    put: accounts("Set the order in which accounts are offered", { requestBody: json(["accountIds"], { accountIds: { type: "array", items: { type: "string" }, description: "Every account once." } }) }, { "409": { description: "The accounts changed meanwhile." } }),
  },
  [`${base}/accounts/{accountId}`]: {
    patch: accounts("Change an account. Razorpay takes only dailyLimit and isActive", { parameters: [accountId], requestBody: json([], ACCOUNT_FIELDS) }, { ...NOT_FOUND, ...EXISTS }),
  },
  [`${base}/accounts/{accountId}/qr`]: {
    get: accounts("QR code of an account", { parameters: [accountId] }, image),
    put: accounts("Save or replace the QR code", { parameters: [accountId], requestBody: form(["file"], { file: { ...file, description: "JPG or PNG, up to 1 MB." } }) }, NOT_FOUND),
  },
  "/api/organization/students/{studentId}/payment-links": {
    post: {
      ...operation("Closed. Students pay in their portal. Older links can still be checked and cancelled.")("Create a payment link (closed)", { parameters: [path("studentId", "Student ID.")] }, { "410": { description: "Payment links are no longer created." } }),
      deprecated: true,
    },
  },
};

import { customFieldAnswersSchema } from "@crm/shared";
import { z } from "zod";
import { amount } from "./fees.js";
import { cleanUtr } from "./utr.js";

const stale = "The form could not be read. Refresh the page and try again.";
/** The form sends the date and time in India, as YYYY-MM-DDTHH:mm. */
const toMoment = (value: string) => new Date(`${value}:00+05:30`);
export const indiaNow = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16);

const text = (label: string, max = 120) =>
  z.string(`Enter ${label}.`).trim().min(1, `Enter ${label}.`).max(max, `This can have up to ${max} characters: ${label}.`);
const utr = z.string("Enter the UTR number.").max(100, "The UTR can have up to 100 characters.").transform(cleanUtr)
  .refine((value) => value !== "", "Enter the UTR number.");
/** Thirteen digits or more, also with spaces or dashes between them, as printed on a card. */
const looksLikeCardNumber = (value: string) => /\d(?:[ -]?\d){12}/.test(value);

/** The extra fields of the form, as JSON, because every field beside the files arrives as text. */
const customFields = z.string(stale).transform((value, context): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    context.addIssue({ code: "custom", message: stale });
    return z.NEVER;
  }
}).pipe(customFieldAnswersSchema);

/** What every payment records. The fields arrive as text beside the files, and the messages are shown to the user. */
const common = {
  paidAt: z.string("Choose the payment date and time.").regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, "Choose the payment date and time.")
    .refine((value) => z.string().date().safeParse(value.slice(0, 10)).success, "Choose the payment date and time.")
    .refine((value) => toMoment(value).getTime() <= Date.now(), "The payment date and time cannot be in the future."),
  amount: z.string("Enter the pay amount.").trim()
    .refine((value) => amount.safeParse(value).success && Number(value) > 0, "Enter a pay amount above zero, with at most 8 digits and 2 decimals."),
  /** Gives whatever is still due after this payment as a concession. */
  restAsConcession: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  ledgerId: z.string("Choose the account that received the money.").min(1, "Choose the account that received the money.").max(64),
  receivedBy: text("the name of the person who took the payment"),
  narration: text("the narration", 500),
  /** The dues the form showed. If they changed meanwhile, the user must look again. */
  currentDues: z.string(stale).refine((value) => amount.safeParse(value).success, stale),
  /** The code of a payment mode the workspace added. `mode` is then the built-in one it works like, and decides the details. */
  modeOption: z.string(stale).min(1, stale).max(100, stale).optional(),
  /** Created once per opened form, so a double click is saved only once. */
  requestId: z.string(stale).uuid(stale),
  customFields: customFields.optional(),
};

/** Each mode has its own details. A detail of another mode is refused, never silently dropped. */
const modes = z.discriminatedUnion("mode", [
  z.object({ ...common, mode: z.literal("CASH") }).strict(),
  z.object({ ...common, mode: z.literal("UPI"), utr }).strict(),
  z.object({ ...common, mode: z.literal("BANK_TRANSFER"), utr, senderName: text("the sender's name") }).strict(),
  z.object({
    ...common,
    mode: z.literal("CARD"),
    cardType: z.enum(["CREDIT", "DEBIT", "OTHER"], "Choose the card type."),
    cardLast4: z.string("Enter the last 4 digits of the card.").trim().regex(/^\d{4}$/, "Enter only the last 4 digits of the card."),
    approvalNumber: z.string("Enter the approval number.").trim().regex(/^[A-Za-z0-9]{1,12}$/, "Enter the approval number from the slip, with up to 12 letters and digits."),
  }).strict(),
  z.object({
    ...common,
    mode: z.literal("CHEQUE"),
    chequeNumber: z.string("Enter the cheque number.").trim().regex(/^\d{4,12}$/, "Enter the cheque number, 4 to 12 digits."),
    chequeDate: z.string("Choose the date on the cheque.").date("Choose the date on the cheque."),
    chequeBank: text("the bank of the cheque").refine((value) => /[a-z\d]/i.test(value), "Enter the bank of the cheque."),
  }).strict(),
], "Choose the payment mode.");

export const paymentSchema = modes
  .refine((input) => input.mode !== "CARD" || ![input.narration, input.receivedBy, ...Object.values(input.customFields ?? {})].some((value) => value && looksLikeCardNumber(value)),
    { message: "Do not write the full card number anywhere. Only its last 4 digits are saved.", path: ["narration"] })
  .refine((input) => input.mode !== "CHEQUE" || !input.restAsConcession,
    { message: "A cheque counts only after it is cleared, so give the concession afterwards.", path: ["restAsConcession"] });
export type PaymentInput = z.infer<typeof paymentSchema>;

/** The columns of the entry that hold these details. */
export const detailColumns = (input: PaymentInput) => {
  const paid = { mode: input.mode, paidAt: toMoment(input.paidAt), entryDate: new Date(input.paidAt.slice(0, 10)), receivedBy: input.receivedBy, narration: input.narration };
  if (input.mode === "UPI") return { ...paid, utr: input.utr };
  if (input.mode === "BANK_TRANSFER") return { ...paid, utr: input.utr, senderName: input.senderName };
  if (input.mode === "CARD") return { ...paid, cardType: input.cardType, cardLast4: input.cardLast4, approvalNumber: input.approvalNumber };
  if (input.mode === "CHEQUE")
    return { ...paid, chequeNumber: input.chequeNumber, chequeDate: new Date(input.chequeDate), chequeBank: input.chequeBank, chequeStatus: "PENDING" as const };
  return paid;
};

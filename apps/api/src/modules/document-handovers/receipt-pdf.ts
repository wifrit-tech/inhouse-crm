import PDFDocument from "pdfkit";
import { HANDOVER_RELATION_LABELS, HANDOVER_STATEMENT, HARD_COPY_LABELS } from "@crm/shared";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import type { HardCopyUser } from "../hard-copies/access.js";
import { findStudent } from "../hard-copies/student-detail.js";
import { readCloudinaryFile } from "../student/cloudinary-storage.js";
import { parseStoredFileKey } from "../student/stored-file.js";
import { sha256 } from "./save.js";

const notFound = () => new ApiError(404, "NOT_FOUND", "This receipt was not found. Refresh the list and try again.");

const readHandover = (user: HardCopyUser, handoverId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const handover = await tx.documentHandover.findFirst({
      where: { id: handoverId, organizationId },
      include: { papers: { orderBy: { document: "asc" }, select: { document: true, receivedOn: true } }, organization: { select: { name: true } } },
    });
    if (!handover) throw notFound();
    // Access follows the lead of today, like the list.
    const student = await findStudent(tx, user, handover.studentId).catch((error: unknown) => {
      throw error instanceof ApiError && error.status === 404 ? notFound() : error;
    });
    return { ...handover, registrationId: student.registrationId };
  });
type Handover = Awaited<ReturnType<typeof readHandover>>;

/** The signature as it was signed, or an error. A file that changed in the storage is never shown as a signature. */
const readSignature = async (fileKey: string, hash: string) => {
  const stored = parseStoredFileKey(fileKey);
  if (!stored) throw notFound();
  const { file } = await readCloudinaryFile(stored).catch(() => {
    throw new ApiError(502, "SIGNATURE_UNAVAILABLE", "The signatures could not be loaded, so the receipt was not created. Try again in a minute.");
  });
  if (sha256(file) !== hash)
    throw new ApiError(409, "SIGNATURE_CHANGED", "A stored signature does not match the one that was signed, so the receipt was not created. Tell your Organization Admin.");
  return file;
};

/** The font has only Western letters. Anything else would print as wrong signs, which is worse than saying so. */
export const printable = (value: string) => (/^[\x20-\x7E\u00A0-\u00FF]*$/.test(value) ? value : "(name in another script, see the CRM)");
const shownDay = (date: Date) => date.toISOString().slice(0, 10).split("-").reverse().join("-");
const shownTime = (date: Date) =>
  new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(date).toUpperCase();

const INK = "#0F172A", MUTED = "#64748B", LINE = "#CBD5E1";

export const buildReceipt = (handover: Omit<Handover, "papers"> & { papers: ReadonlyArray<Pick<Handover["papers"][number], "document" | "receivedOn">> }, signatures: { student: Buffer; parent: Buffer }) =>
  new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `Document Handover Receipt ${handover.receiptNo}` } });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const left = 48, width = doc.page.width - 96, half = (width - 24) / 2;
    const field = (label: string, value: string, x: number, y: number) => {
      doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(label, x, y, { width: half });
      doc.font("Helvetica-Bold").fontSize(10.5).fillColor(INK).text(value, x, y + 11, { width: half });
      return doc.y + 9;
    };
    const line = (y: number) => doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.6).strokeColor(LINE).stroke();

    doc.font("Helvetica-Bold").fontSize(15).fillColor(INK).text(printable(handover.organization.name), left, 48, { width });
    doc.font("Helvetica").fontSize(11).fillColor(MUTED).text("Document Handover Receipt", { width });
    let y = doc.y + 10;
    line(y);
    y += 14;
    for (const [[first, one], [second, two]] of [
      [["Receipt No", handover.receiptNo], ["Date", `${shownDay(handover.handedOverOn)}, ${shownTime(handover.createdAt)}`]],
      [["Student Name", printable(handover.studentName)], ["Student ID", handover.registrationId]],
      [["Handed Over By", printable(handover.staffName)], ["Rack", handover.rackName ? printable(handover.rackName) : "Not set"]],
    ] as const)
      y = Math.max(field(first, one, left, y), field(second, two, left + half + 24, y));

    y += 8;
    doc.rect(left, y, width, 22).fill("#EEF2FF");
    doc.font("Helvetica-Bold").fontSize(9).fillColor(INK);
    doc.text("#", left + 8, y + 7).text("Original Document", left + 36, y + 7).text("Received by us on", left + width - 130, y + 7, { width: 122 });
    y += 22;
    handover.papers.forEach(({ document, receivedOn }, index) => {
      doc.font("Helvetica").fontSize(10).fillColor(INK);
      doc.text(String(index + 1), left + 8, y + 7).text(HARD_COPY_LABELS[document], left + 36, y + 7).text(shownDay(receivedOn), left + width - 130, y + 7, { width: 122 });
      y += 24;
      line(y);
    });

    y += 20;
    doc.font("Helvetica-Bold").fontSize(11).fillColor(INK).text(HANDOVER_STATEMENT, left, y, { width });
    y = doc.y + 16;
    for (const [x, image, title, name] of [
      [left, signatures.student, "Student's Signature", printable(handover.studentName)],
      [left + half + 24, signatures.parent, `${HANDOVER_RELATION_LABELS[handover.parentRelation]}'s Signature`, printable(handover.parentName)],
    ] as const) {
      doc.rect(x, y, half, 122).lineWidth(0.6).strokeColor(LINE).stroke();
      doc.image(image, x + 6, y + 6, { fit: [half - 12, 110], align: "center", valign: "center" });
      doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(title, x, y + 129, { width: half });
      doc.font("Helvetica-Bold").fontSize(10.5).fillColor(INK).text(name, x, y + 140, { width: half });
    }
    doc.end();
  });

/** The signed receipt. It is made from rows that can never change, so it is always the same. */
export const createReceipt = async (user: HardCopyUser, handoverId: string) => {
  const handover = await readHandover(user, handoverId);
  const [student, parent] = await Promise.all([
    readSignature(handover.studentSignatureKey, handover.studentSignatureHash),
    readSignature(handover.parentSignatureKey, handover.parentSignatureHash),
  ]);
  return { fileName: `handover-${handover.receiptNo}.pdf`, body: await buildReceipt(handover, { student, parent }) };
};

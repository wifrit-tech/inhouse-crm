import { readdir } from "node:fs/promises";
import { basename, extname } from "node:path";
import { tenantTransaction } from "../../lib/prisma.js";
import { readCloudinaryFile } from "./cloudinary-storage.js";
import { parseStoredFileKey, storeStudentFile } from "./stored-file.js";
import { MAX_UPLOAD_BYTES, readLocalStudentFile, resolveStudentFile } from "./upload.js";

/** One local file and every record that points to it. */
type LocalFile = { fileKey: string; studentId: string; usedBy: string[] };

const findLocalFiles = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const files = new Map<string, LocalFile>();
    const add = (fileKey: string | null, studentId: string, usedBy: string) => {
      if (!fileKey?.trim() || parseStoredFileKey(fileKey)) return;
      const file = files.get(fileKey) ?? { fileKey, studentId, usedBy: [] };
      file.usedBy.push(usedBy);
      files.set(fileKey, file);
    };
    const where = { organizationId };
    for (const row of await tx.studentDocument.findMany({ where: { ...where, storageProvider: "LOCAL" }, select: { id: true, studentId: true, fileKey: true } }))
      add(row.fileKey, row.studentId, `StudentDocument ${row.id}`);
    for (const row of await tx.collegeApplication.findMany({ where, select: { id: true, studentId: true, letterFileKey: true, invitationFileKey: true, visaFileKey: true } }))
      for (const fileKey of [row.letterFileKey, row.invitationFileKey, row.visaFileKey]) add(fileKey, row.studentId, `CollegeApplication ${row.id}`);
    for (const row of await tx.student.findMany({ where, select: { id: true, ticketFileKey: true, photoFileKey: true } }))
      for (const fileKey of [row.ticketFileKey, row.photoFileKey]) add(fileKey, row.id, `Student ${row.id}`);
    for (const row of await tx.payment.findMany({ where, select: { id: true, studentId: true, proofFileKey: true } }))
      add(row.proofFileKey, row.studentId, `Payment ${row.id}`);
    for (const row of await tx.paymentProof.findMany({ where, select: { id: true, storageKey: true, payment: { select: { studentId: true } } } }))
      add(row.storageKey, row.payment.studentId, `PaymentProof ${row.id}`);
    return [...files.values()];
  });

const readForMigration = async (organizationId: string, { fileKey }: LocalFile) => {
  if (!fileKey.startsWith(`student/${organizationId}/`)) return { problem: "NOT_A_LOCAL_PATH" };
  const local = await readLocalStudentFile(fileKey);
  if (!local) return { problem: "MISSING_OR_UNSUPPORTED" };
  return local.file.length > MAX_UPLOAD_BYTES ? { problem: "TOO_LARGE" } : { file: local.file };
};

/** Uploads one file, reads it back to compare, then points every record at the new copy. */
const moveFile = async (organizationId: string, { fileKey: from, studentId }: LocalFile, file: Buffer) => {
  // The same ID on every run means a repeated run reuses the first upload.
  const { fileKey: to, asset } = await storeStudentFile({ organizationId, studentId, file, fileId: basename(from, extname(from)) });
  const stored = await readCloudinaryFile(asset, true);
  if (!stored.file.equals(file)) throw new Error("COPY_DIFFERS");
  await tenantTransaction(organizationId, async (tx) => {
    const where = { organizationId };
    await tx.studentDocument.updateMany({ where: { ...where, storageProvider: "LOCAL", fileKey: from }, data: { ...asset, fileKey: to } });
    for (const field of ["letterFileKey", "invitationFileKey", "visaFileKey"] as const)
      await tx.collegeApplication.updateMany({ where: { ...where, [field]: from }, data: { [field]: to } });
    for (const field of ["ticketFileKey", "photoFileKey"] as const)
      await tx.student.updateMany({ where: { ...where, [field]: from }, data: { [field]: to } });
    await tx.payment.updateMany({ where: { ...where, proofFileKey: from }, data: { proofFileKey: to } });
    await tx.paymentProof.updateMany({ where: { ...where, storageKey: from }, data: { storageKey: to } });
    await tx.auditLog.create({ data: { organizationId, action: "storage.file_moved_to_cloudinary", recordType: "Student", recordId: studentId, metadata: { from, to } } });
  });
};

const listFilesOnDisk = async (organizationId: string) => {
  const folder = resolveStudentFile(`student/${organizationId}`);
  const entries = folder ? await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []) : [];
  return entries.filter((entry) => entry.isFile()).map(({ name }) => name);
};

/** Reports what would move, and moves it only with `apply`. Local files are never changed or deleted. */
export const migrateLocalFiles = async (organizationId: string, apply = false) => {
  const files = await findLocalFiles(organizationId);
  const names = new Set(files.map(({ fileKey }) => basename(fileKey)));
  const report = {
    organizationId,
    mode: apply ? "apply" : "dry-run",
    ready: 0,
    readyBytes: 0,
    moved: 0,
    problems: [] as Array<{ usedBy: string[]; problem: string }>,
    filesOnDiskWithoutLocalRecord: (await listFilesOnDisk(organizationId)).filter((name) => !names.has(name)).length,
  };
  for (const local of files) {
    const { file, problem } = await readForMigration(organizationId, local);
    if (!file) {
      report.problems.push({ usedBy: local.usedBy, problem: problem! });
      continue;
    }
    report.ready += 1;
    report.readyBytes += file.length;
    if (!apply) continue;
    try {
      await moveFile(organizationId, local, file);
      report.moved += 1;
    } catch (error) {
      const { reason, code, message } = error as { reason?: string; code?: string; message?: string };
      report.problems.push({ usedBy: local.usedBy, problem: reason ?? code ?? (message === "COPY_DIFFERS" ? message : "FAILED") });
    }
  }
  return report;
};

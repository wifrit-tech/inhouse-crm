import type { Response } from "express";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { sendStudentDocumentPreview } from "../student/cloudinary-storage.js";
import { sendStoredFile } from "../student/stored-file.js";
import { findConsultancyStudent, type ConsultancyUser } from "./access.js";

/** Uploading a new photo document clears `photoFileKey`, so that column is only for older students. */
export const findStudentPhoto = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  studentId: string,
) => {
  const document = await tx.studentDocument.findFirst({
    where: {
      organizationId,
      studentId,
      docType: { code: "PASSPORT_SIZE_PHOTO" },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      storageProvider: true,
      fileKey: true,
      cloudinaryPublicId: true,
      cloudinaryResourceType: true,
      cloudinaryFormat: true,
    },
  });
  if (document) return { document };
  const student = await tx.student.findFirst({
    where: { id: studentId, organizationId },
    select: { photoFileKey: true },
  });
  return student?.photoFileKey ? { fileKey: student.photoFileKey } : null;
};

export const sendStudentPhoto = async (
  res: Response,
  user: ConsultancyUser,
  studentId: string,
) => {
  const photo = await tenantTransaction(user.organizationId, async (tx) => {
    await findConsultancyStudent(tx, user, studentId);
    return findStudentPhoto(tx, user.organizationId, studentId);
  });
  if (!photo)
    throw new ApiError(404, "NOT_FOUND", "This student has no photo.");
  if (photo.document) await sendStudentDocumentPreview(res, photo.document);
  else await sendStoredFile(res, photo.fileKey);
};

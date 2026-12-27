import type { Response } from "express";
import { ApiError } from "../../lib/errors.js";
import {
  destroyCloudinaryStudentDocument,
  sendCloudinaryStudentPreview,
  uploadStudentDocumentToCloudinary,
  type CloudinaryDocumentMetadata,
} from "./cloudinary-storage.js";
import { detectStudentDocumentType, MAX_UPLOAD_BYTES, sendStudentPreview } from "./upload.js";

/**
 * File columns such as `proofFileKey` hold one text value. New files are written as
 * `cloudinary:<image|raw>:<format>:<public ID>`; any other value is an older path on the local disk.
 */
const STORED_FILE = /^cloudinary:(image|raw):([a-z0-9]+):(.+)$/;

export const toStoredFileKey = (asset: CloudinaryDocumentMetadata) =>
  `cloudinary:${asset.cloudinaryResourceType}:${asset.cloudinaryFormat}:${asset.cloudinaryPublicId}`;

export const parseStoredFileKey = (fileKey: string) => {
  const match = STORED_FILE.exec(fileKey);
  return match && { cloudinaryResourceType: match[1]!, cloudinaryFormat: match[2]!, cloudinaryPublicId: match[3]! };
};

/** Stores a private file in Cloudinary. Call removeStoredFile if the record cannot be saved afterwards. */
export const storeStudentFile = async (input: {
  organizationId: string;
  studentId: string;
  file: Buffer;
  /** Repeating an upload with the same ID does not create a second file. */
  fileId?: string;
  maxBytes?: number;
}) => {
  const detected = detectStudentDocumentType(input.file);
  if (!detected)
    throw new ApiError(415, "INVALID_FILE_TYPE", "Upload a PDF, JPG, PNG, DOC, or DOCX file whose contents match its file type.");
  const asset = await uploadStudentDocumentToCloudinary({
    organizationId: input.organizationId,
    studentId: input.studentId,
    documentId: input.fileId,
    file: input.file,
    extension: detected.extension,
    maxBytes: input.maxBytes ?? MAX_UPLOAD_BYTES,
  });
  return { fileKey: toStoredFileKey(asset), asset };
};

/** Cleans up a new upload whose record was not saved. Older local files are never deleted. */
export const removeStoredFile = async (fileKey: string) => {
  const stored = parseStoredFileKey(fileKey);
  if (stored) await destroyCloudinaryStudentDocument(stored.cloudinaryPublicId, stored.cloudinaryResourceType);
};

/** The caller must check that the user may see this file first. */
export const sendStoredFile = async (res: Response, fileKey: string, download = false) => {
  const stored = parseStoredFileKey(fileKey);
  if (!stored) return sendStudentPreview(res, fileKey, download);
  await sendCloudinaryStudentPreview(res, { ...stored, fileName: `download.${stored.cloudinaryFormat}` }, download);
};

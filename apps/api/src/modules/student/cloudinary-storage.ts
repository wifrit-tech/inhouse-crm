import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import type { Response } from "express";
import { ApiError } from "../../lib/errors.js";
import { sendStudentDownload } from "./upload.js";
import { compressStudentFile } from "./compress-file.js";
import {
  detectStudentDocumentType,
  MAX_STUDENT_DOCUMENT_BYTES,
  readStudentPreviewFile,
} from "./upload.js";

const CLOUDINARY_TIMEOUT_MS = 30_000;
const PRIVATE_URL_TTL_SECONDS = 5 * 60;

type CloudinaryConfiguration = {
  folder: string;
};

const getConfiguration = (): CloudinaryConfiguration => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  const folder = process.env.CLOUDINARY_FOLDER?.trim().replace(
    /^\/+|\/+$/g,
    "",
  );
  if (!cloudName || !apiKey || !apiSecret || !folder) {
    throw new ApiError(
      503,
      "STORAGE_NOT_CONFIGURED",
      "Student document storage is not configured.",
    );
  }
  if (folder.split("/").some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))) {
    throw new ApiError(
      503,
      "STORAGE_NOT_CONFIGURED",
      "Student document storage is not configured.",
    );
  }
  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
  return { folder };
};

export const assertCloudinaryConfigured = () => {
  try {
    getConfiguration();
  } catch {
    throw new Error(
      "Student document storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, and CLOUDINARY_FOLDER for the API environment.",
    );
  }
};

export type CloudinaryDocumentMetadata = {
  storageProvider: "CLOUDINARY";
  cloudinaryPublicId: string;
  cloudinaryResourceType: "image" | "raw";
  cloudinaryFormat: string;
  sizeBytes: number;
  checksum: string | null;
};

export const uploadStudentDocumentToCloudinary = async (input: {
  organizationId: string;
  studentId: string;
  documentId?: string;
  fileName?: string;
  file: Buffer;
  extension: string;
  /** Defaults to the 10 MB limit for documents uploaded by students. */
  maxBytes?: number;
}): Promise<CloudinaryDocumentMetadata> => {
  const maxBytes = input.maxBytes ?? MAX_STUDENT_DOCUMENT_BYTES;
  if (input.file.length > maxBytes) {
    throw new ApiError(
      413,
      "FILE_TOO_LARGE",
      `Please reduce the file to ${Math.floor(maxBytes / 1024 / 1024)} MB or less and upload it again.`,
    );
  }
  const detected = detectStudentDocumentType(input.file);
  if (!detected || detected.extension !== input.extension.toLowerCase()) {
    throw new ApiError(
      415,
      "INVALID_FILE_TYPE",
      "Upload a PDF, JPG, PNG, DOC, or DOCX file whose contents match its file type.",
    );
  }
  const { folder } = getConfiguration();
  const file = await compressStudentFile(input.file, detected.extension);
  const documentId = input.documentId ?? randomUUID();
  const resourceType =
    input.extension === ".jpg" || input.extension === ".png" ? "image" : "raw";
  const basePublicId = `${folder}/${input.organizationId}/${input.studentId}/${documentId}`;
  const publicId =
    resourceType === "raw" ? `${basePublicId}${input.extension}` : basePublicId;
  const result = await new Promise<{
    public_id: string;
    resource_type: string;
    format: string;
    bytes: number;
    etag?: string;
  }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: resourceType,
        type: "authenticated",
        public_id: publicId,
        overwrite: false,
        use_filename: false,
        unique_filename: false,
      },
      (error, response) => {
        if (error || !response) {
          reject(
            new ApiError(
              502,
              "STORAGE_UPLOAD_FAILED",
              "The document could not be stored. Please try again.",
            ),
          );
          return;
        }
        resolve(response);
      },
    );
    Readable.from([file]).pipe(stream);
  });
  return {
    storageProvider: "CLOUDINARY",
    cloudinaryPublicId: result.public_id,
    cloudinaryResourceType: result.resource_type as "image" | "raw",
    cloudinaryFormat: result.format || input.extension.slice(1),
    sizeBytes: result.bytes,
    checksum: result.etag ?? null,
  };
};

export const destroyCloudinaryStudentDocument = async (
  publicId: string,
  resourceType: string,
) => {
  try {
    getConfiguration();
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      type: "authenticated",
      invalidate: true,
    });
    if (result.result !== "ok" && result.result !== "not found")
      throw new Error("Asset cleanup failed");
  } catch {
    console.error("Cloudinary student document cleanup failed", {
      public_id: publicId,
    });
  }
};

type CloudinaryFileReference = {
  cloudinaryPublicId: string | null;
  cloudinaryResourceType: string | null;
  cloudinaryFormat: string | null;
  fileName?: string;
};

/** Fetches a private file with a short-lived signed URL. The URL is never returned to the browser. */
export const readCloudinaryFile = async (
  document: CloudinaryFileReference,
  download = false,
) => {
  if (
    !document.cloudinaryPublicId ||
    !document.cloudinaryResourceType ||
    !document.cloudinaryFormat
  ) {
    throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
  }
  const { cloudinaryPublicId, cloudinaryResourceType, cloudinaryFormat } =
    document;
  if (cloudinaryResourceType !== "image" && cloudinaryResourceType !== "raw") {
    throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
  }
  const mimeByFormat: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  if (!mimeByFormat[cloudinaryFormat.toLowerCase()] || (!download && ["doc", "docx"].includes(cloudinaryFormat.toLowerCase()))) {
    throw new ApiError(
      415,
      "PREVIEW_UNSUPPORTED",
      "This document cannot be previewed in the app.",
    );
  }
  getConfiguration();
  const url = cloudinary.utils.private_download_url(
    cloudinaryPublicId,
    cloudinaryFormat,
    {
      resource_type: cloudinaryResourceType,
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + PRIVATE_URL_TTL_SECONDS,
      attachment: download,
    },
  );
  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(CLOUDINARY_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
  }
  if (!response.ok)
    throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
  let file: Buffer;
  try {
    file = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
  }
  const detected = detectStudentDocumentType(file);
  if (!detected || (!download && ![".pdf", ".jpg", ".png"].includes(detected.extension))) {
    throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
  }
  return { file, mimeType: detected.mimeType };
};

export const sendCloudinaryStudentPreview = async (
  res: Response,
  document: CloudinaryFileReference,
  download = false,
) => {
  const { file, mimeType } = await readCloudinaryFile(document, download);
  res.set({
    "Content-Type": mimeType,
    "Content-Disposition": download ? `attachment; filename="${(document.fileName ?? "download").replace(/["\\/\r\n]/g, "_")}"` : "inline",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  res.send(file);
};

export const sendStudentDocumentPreview = async (
  res: Response,
  document: {
    storageProvider: "LOCAL" | "CLOUDINARY";
    fileKey: string | null;
    cloudinaryPublicId: string | null;
    cloudinaryResourceType: string | null;
    cloudinaryFormat: string | null;
    fileName?: string;
  },
  download = false,
) => {
  if (document.storageProvider === "LOCAL") {
    if (download) {
      if (!document.fileKey) throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
      await sendStudentDownload(res, document.fileKey, document.fileName);
      return;
    }
    if (!document.fileKey)
      throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
    const local = await readStudentPreviewFile(document.fileKey);
    if (!local) throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
    res.set({
      "Content-Type": local.mimeType,
      "Content-Disposition": download ? "attachment" : "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    res.send(local.file);
    return;
  }
  await sendCloudinaryStudentPreview(res, document, download);
};

export const getCloudinaryDocumentExtension = (
  file: Buffer,
  expectedExtension: string,
) => {
  const detected = detectStudentDocumentType(file);
  if (!detected || detected.extension !== expectedExtension) {
    throw new ApiError(
      415,
      "INVALID_FILE_TYPE",
      "The document contents do not match the selected file type.",
    );
  }
  return detected.extension;
};

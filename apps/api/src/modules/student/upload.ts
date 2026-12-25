import { randomUUID } from "node:crypto";
import { extname, relative, resolve, sep } from "node:path";
import {
  mkdir,
  open,
  readFile,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import type { Request, RequestHandler, Response } from "express";
import Busboy from "busboy";
import multer, { MulterError } from "multer";
import { ApiError } from "../../lib/errors.js";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_STUDENT_DOCUMENT_BYTES = 200 * 1024;
export const MAX_PAYMENT_PROOF_BYTES = 2 * 1024 * 1024;

export const STUDENT_DOCUMENT_TYPES = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

export type StudentDocumentExtension = keyof typeof STUDENT_DOCUMENT_TYPES;

export const detectStudentDocumentType = (
  file: Buffer,
): { extension: StudentDocumentExtension; mimeType: string } | null => {
  if (file.subarray(0, 5).toString("ascii") === "%PDF-")
    return { extension: ".pdf", mimeType: STUDENT_DOCUMENT_TYPES[".pdf"] };
  if (
    file.length >= 8 &&
    file.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return { extension: ".png", mimeType: STUDENT_DOCUMENT_TYPES[".png"] };
  if (
    file.length >= 3 &&
    file[0] === 0xff &&
    file[1] === 0xd8 &&
    file[2] === 0xff
  )
    return { extension: ".jpg", mimeType: STUDENT_DOCUMENT_TYPES[".jpg"] };
  if (
    file.length >= 8 &&
    file
      .subarray(0, 8)
      .equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) &&
    file.includes(Buffer.from("WordDocument")) &&
    (file.includes(Buffer.from("0Table")) ||
      file.includes(Buffer.from("1Table")))
  )
    return { extension: ".doc", mimeType: STUDENT_DOCUMENT_TYPES[".doc"] };
  if (
    file.subarray(0, 4).toString("ascii") === "PK\x03\x04" &&
    file.includes(Buffer.from("[Content_Types].xml")) &&
    file.includes(Buffer.from("word/document.xml"))
  )
    return { extension: ".docx", mimeType: STUDENT_DOCUMENT_TYPES[".docx"] };
  return null;
};

const storageRoot = resolve(
  process.env.STUDENT_UPLOAD_DIR ?? resolve(process.cwd(), "uploads"),
);

const safeExtension = (fileName: string) => {
  const extension = extname(fileName).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(extension) ? extension : "";
};

export type ParsedUpload = {
  fileName: string;
  mimeType: string;
  file: Buffer;
  fields: Record<string, string>;
};

const studentDocumentMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_STUDENT_DOCUMENT_BYTES + 1,
    files: 1,
    fields: 12,
    parts: 13,
    fieldSize: 4096,
  },
});

type StudentDocumentUploadRequest = Request & {
  parsedStudentDocument?: ParsedUpload;
};

export const parseStudentDocumentUpload: RequestHandler = (req, res, next) => {
  studentDocumentMulter.single("file")(req, res, (error?: unknown) => {
    if (error) {
      if (error instanceof MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          next(
            new ApiError(
              413,
              "FILE_TOO_LARGE",
              "Please reduce the file to 200 KB or less and upload it again.",
            ),
          );
          return;
        }
        if (error.code === "LIMIT_UNEXPECTED_FILE") {
          next(
            new ApiError(
              400,
              "INVALID_FILE",
              'Upload one file using the "file" field.',
            ),
          );
          return;
        }
        next(
          new ApiError(
            400,
            "VALIDATION_ERROR",
            "The upload request has too many fields or parts.",
          ),
        );
        return;
      }
      next(
        new ApiError(400, "INVALID_FILE", "The upload request is malformed."),
      );
      return;
    }

    const file = req.file;
    if (!file) {
      next(new ApiError(400, "FILE_REQUIRED", "Choose a file to upload."));
      return;
    }
    if (file.size > MAX_STUDENT_DOCUMENT_BYTES) {
      next(
        new ApiError(
          413,
          "FILE_TOO_LARGE",
          "Please reduce the file to 200 KB or less and upload it again.",
        ),
      );
      return;
    }

    const detected = detectStudentDocumentType(file.buffer);
    const extension = extname(file.originalname).toLowerCase();
    if (!detected || detected.extension !== extension) {
      next(
        new ApiError(
          415,
          "INVALID_FILE_TYPE",
          "Upload a PDF, JPG, PNG, DOC, or DOCX file whose contents match its file type.",
        ),
      );
      return;
    }

    const fields: Record<string, string> = {};
    for (const [name, value] of Object.entries(req.body ?? {})) {
      if (typeof value === "string") fields[name] = value;
    }
    (req as StudentDocumentUploadRequest).parsedStudentDocument = {
      fileName: file.originalname,
      mimeType: detected.mimeType,
      file: file.buffer,
      fields,
    };
    next();
  });
};

export const getParsedStudentDocument = (req: Request): ParsedUpload => {
  const upload = (req as StudentDocumentUploadRequest).parsedStudentDocument;
  if (!upload)
    throw new ApiError(400, "FILE_REQUIRED", "Choose a file to upload.");
  return upload;
};

export const parseSingleFile = (
  req: Request,
  options: { maxBytes?: number; studentDocument?: boolean; paymentProof?: boolean } = {},
) =>
  new Promise<ParsedUpload>((resolvePromise, reject) => {
    const maxBytes = options.maxBytes ?? MAX_UPLOAD_BYTES;
    let settled = false;
    let fileName = "";
    let mimeType = "application/octet-stream";
    let fileSeen = false;
    let fileSize = 0;
    const chunks: Buffer[] = [];
    const fields: Record<string, string> = {};
    let parser: ReturnType<typeof Busboy>;

    const fail = (error: ApiError) => {
      if (settled) return;
      settled = true;
      try {
        req.unpipe(parser);
        parser.destroy();
      } catch {
        // The stream may already be closed.
      }
      reject(error);
    };

    try {
      parser = Busboy({
        headers: req.headers,
        limits: {
          files: 1,
          fields: 12,
          parts: 13,
          fieldSize: 4096,
          // Busboy fires `limit` at the configured size, so permit one extra
          // byte to distinguish a file exactly at the cap from an oversized one.
          fileSize: maxBytes + 1,
        },
      });
    } catch {
      reject(new ApiError(400, "FILE_REQUIRED", "Choose a file to upload."));
      return;
    }

    parser.on("file", (fieldName, stream, info) => {
      if (fieldName !== "file" || fileSeen) {
        stream.resume();
        fail(
          new ApiError(
            400,
            "FILE_REQUIRED",
            'Upload the file using the "file" field.',
          ),
        );
        return;
      }
      fileSeen = true;
      fileName = info.filename ?? "upload";
      mimeType = info.mimeType || mimeType;
      stream.on("data", (chunk: Buffer) => {
        fileSize += chunk.length;
        if (fileSize <= maxBytes) chunks.push(chunk);
      });
      stream.on("limit", () =>
        fail(
          new ApiError(
            413,
            "FILE_TOO_LARGE",
            options.studentDocument
              ? "Please reduce the file to 200 KB or less and upload it again."
              : `File is too large (max ${Math.floor(maxBytes / 1024)} KB).`,
          ),
        ),
      );
      stream.on("error", () =>
        fail(
          new ApiError(
            400,
            "INVALID_FILE",
            "The uploaded file could not be read.",
          ),
        ),
      );
    });
    parser.on("field", (name, value) => {
      fields[name] = value;
    });
    parser.on("filesLimit", () =>
      fail(
        new ApiError(
          400,
          "INVALID_FILE",
          "Only one file can be uploaded at a time.",
        ),
      ),
    );
    parser.on("fieldsLimit", () =>
      fail(new ApiError(400, "VALIDATION_ERROR", "Too many upload fields.")),
    );
    parser.on("partsLimit", () =>
      fail(new ApiError(400, "VALIDATION_ERROR", "Too many upload fields.")),
    );
    parser.on("error", () =>
      fail(
        new ApiError(400, "INVALID_FILE", "The upload request is malformed."),
      ),
    );
    parser.on("finish", () => {
      if (settled) return;
      if (!fileSeen) {
        fail(new ApiError(400, "FILE_REQUIRED", "Choose a file to upload."));
        return;
      }
      if (fileSize > maxBytes) {
        fail(
          new ApiError(
            413,
            "FILE_TOO_LARGE",
            options.studentDocument
              ? "Please reduce the file to 200 KB or less and upload it again."
              : `File is too large (max ${Math.floor(maxBytes / 1024)} KB).`,
          ),
        );
        return;
      }
      const file = Buffer.concat(chunks);
      if (options.studentDocument || options.paymentProof) {
        const detected = detectStudentDocumentType(file);
        const extension = extname(fileName).toLowerCase();
        const allowed: readonly string[] = options.paymentProof ? [".pdf", ".jpg", ".png"] : Object.keys(STUDENT_DOCUMENT_TYPES);
        const extensionMatches = detected?.extension === extension || (options.paymentProof && extension === ".jpeg" && detected?.extension === ".jpg");
        if (!detected || !extensionMatches || !allowed.includes(extension === ".jpeg" ? ".jpg" : extension)) {
          fail(
            new ApiError(
              415,
              "INVALID_FILE_TYPE",
              options.paymentProof ? "Upload a PDF, JPG, or PNG file whose contents match its file type." : "Upload a PDF, JPG, PNG, DOC, or DOCX file whose contents match its file type.",
            ),
          );
          return;
        }
        mimeType = detected.mimeType;
      }
      settled = true;
      resolvePromise({
        fileName,
        mimeType,
        file,
        fields,
      });
    });
    req.pipe(parser);
  });

export const storeStudentFile = async (input: {
  organizationId: string;
  studentId: string;
  folder: "documents" | "payments";
  fileName: string;
  file: Buffer;
}) => {
  const extension = safeExtension(input.fileName);
  const relativeKey = [
    "student",
    input.organizationId,
    input.studentId,
    input.folder,
    `${randomUUID()}${extension}`,
  ].join("/");
  const target = resolve(storageRoot, relativeKey);
  if (!target.startsWith(`${storageRoot}${sep}`))
    throw new ApiError(400, "INVALID_FILE", "The file path is invalid.");
  await mkdir(resolve(target, ".."), { recursive: true });
  await writeFile(target, input.file);
  return relativeKey;
};

export const resolveStudentFile = (fileKey: string) => {
  const target = resolve(storageRoot, fileKey);
  const pathFromRoot = relative(storageRoot, target);
  if (
    !pathFromRoot ||
    pathFromRoot === ".." ||
    pathFromRoot.startsWith(`..${sep}`)
  )
    return null;
  if (target === storageRoot || !target.startsWith(`${storageRoot}${sep}`))
    return null;
  return target;
};

export const readLegacyStudentDocumentForImport = async (
  fileKey: string,
  organizationId: string,
  studentId: string,
) => {
  const expectedPrefix = `student/${organizationId}/${studentId}/documents/`;
  if (
    typeof fileKey !== "string" ||
    fileKey.includes("\\") ||
    !fileKey.startsWith(expectedPrefix)
  )
    return null;
  const fileName = fileKey.slice(expectedPrefix.length);
  if (
    !fileName ||
    fileName.includes("/") ||
    fileName === "." ||
    fileName === ".."
  )
    return null;
  const path = resolveStudentFile(fileKey);
  if (!path) return null;
  try {
    const [resolvedRoot, resolvedPath, resolvedDirectory] = await Promise.all([
      realpath(storageRoot),
      realpath(path),
      realpath(resolve(storageRoot, expectedPrefix)),
    ]);
    const expectedDirectory = resolve(resolvedRoot, expectedPrefix);
    if (
      resolvedDirectory !== expectedDirectory ||
      !resolvedPath.startsWith(`${expectedDirectory}${sep}`)
    )
      return null;
    const handle = await open(resolvedPath, "r");
    let file: Buffer;
    try {
      const fileStats = await handle.stat();
      if (!fileStats.isFile()) return null;
      if (fileStats.size > MAX_STUDENT_DOCUMENT_BYTES) {
        throw new ApiError(
          413,
          "FILE_TOO_LARGE",
          "Please reduce the file to 200 KB or less and upload it again.",
        );
      }
      file = await handle.readFile();
    } finally {
      await handle.close();
    }
    const detected = detectStudentDocumentType(file);
    if (!detected || detected.extension !== extname(fileName).toLowerCase()) {
      throw new ApiError(
        415,
        "INVALID_FILE_TYPE",
        "Upload a PDF, JPG, PNG, DOC, or DOCX file whose contents match its file type.",
      );
    }
    return { file, extension: detected.extension, mimeType: detected.mimeType };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return null;
  }
};

export const readStudentPreviewFile = async (fileKey: string) => {
  const path = resolveStudentFile(fileKey);
  if (!path) return null;
  try {
    const [resolvedRoot, resolvedPath] = await Promise.all([
      realpath(storageRoot),
      realpath(path),
    ]);
    if (
      !resolvedPath.startsWith(`${resolvedRoot}${sep}`) ||
      !(await stat(resolvedPath)).isFile()
    )
      return null;
    const file = await readFile(resolvedPath);
    const detected = detectStudentDocumentType(file);
    if (!detected || ![".pdf", ".jpg", ".png"].includes(detected.extension))
      return null;
    return { file, mimeType: detected.mimeType };
  } catch {
    return null;
  }
};

export const sendStudentPreview = async (res: Response, fileKey: string, download = false) => {
  if (download) return sendStudentDownload(res, fileKey);
  const preview = await readStudentPreviewFile(fileKey);
  if (!preview) throw new ApiError(404, "NOT_FOUND", "Preview file not found.");
  res.set({
    "Content-Type": preview.mimeType,
    "Content-Disposition": download ? "attachment" : "inline",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  res.send(preview.file);
};

export const sendStudentDownload = async (res: Response, fileKey: string, fileName?: string) => {
  const path = resolveStudentFile(fileKey);
  if (!path) throw new ApiError(404, "NOT_FOUND", "File not found.");
  try {
    const [rootPath, resolvedPath] = await Promise.all([realpath(storageRoot), realpath(path)]);
    if (!resolvedPath.startsWith(`${rootPath}${sep}`) || !(await stat(resolvedPath)).isFile())
      throw new ApiError(404, "NOT_FOUND", "File not found.");
    const file = await readFile(resolvedPath);
    const detected = detectStudentDocumentType(file);
    if (!detected) throw new ApiError(404, "NOT_FOUND", "File not found.");
    const name = (fileName ?? fileKey.split("/").at(-1) ?? "download").replace(/["\\\r\n]/g, "_");
    res.set({ "Content-Type": detected.mimeType, "Content-Disposition": `attachment; filename="${name}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" });
    res.send(file);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(404, "NOT_FOUND", "File not found.");
  }
};

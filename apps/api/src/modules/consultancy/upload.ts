import { extname } from "node:path";
import type { Request, Response } from "express";
import multer, { MulterError } from "multer";
import { ApiError } from "../../lib/errors.js";
import { detectStudentDocumentType } from "../student/upload.js";

export const MAX_FILES = 5;
/** Only for new Consultancy payment files. Registration proofs keep their own limit, and older files still open. */
export const MAX_FILE_BYTES = 200 * 1024;
/** The form has at most 14 fields. */
const MAX_FIELDS = 16;
/** The extra fields come as one text: 30 of them with up to 500 characters each, in any language. */
const MAX_FIELD_BYTES = 64 * 1024;
const ALLOWED = [".pdf", ".jpg", ".png"];

const parser = multer({
  storage: multer.memoryStorage(),
  // The limit fires at the configured size, so one more byte lets a file of exactly the maximum pass.
  limits: {
    files: MAX_FILES,
    fileSize: MAX_FILE_BYTES + 1,
    fields: MAX_FIELDS,
    parts: MAX_FIELDS + MAX_FILES,
    fieldSize: MAX_FIELD_BYTES,
  },
}).array("files", MAX_FILES);

const explain = (error: unknown) => {
  const code = error instanceof MulterError ? error.code : "";
  if (code === "LIMIT_FILE_SIZE")
    return new ApiError(
      413,
      "FILE_TOO_LARGE",
      "Each file must be 200 KB or smaller. Make the file smaller and try again.",
    );
  if (code === "LIMIT_FILE_COUNT" || code === "LIMIT_UNEXPECTED_FILE")
    return new ApiError(
      400,
      "TOO_MANY_FILES",
      `Add up to ${MAX_FILES} files to one payment.`,
    );
  return new ApiError(
    400,
    "VALIDATION_ERROR",
    "The form could not be read. Refresh the page and try again.",
  );
};

/** Reads the payment form. Call it only after checking the permission, so nobody else can send files. */
export const readPaymentForm = async (req: Request, res: Response) => {
  await new Promise<void>((resolve, reject) =>
    parser(req, res, (error?: unknown) =>
      error ? reject(explain(error)) : resolve(),
    ),
  );
  const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map(
    ({ buffer, originalname, size }) => {
      if (size > MAX_FILE_BYTES)
        throw explain(new MulterError("LIMIT_FILE_SIZE"));
      const extension = extname(originalname)
        .toLowerCase()
        .replace(".jpeg", ".jpg");
      const detected = detectStudentDocumentType(buffer);
      if (
        !detected ||
        detected.extension !== extension ||
        !ALLOWED.includes(extension)
      )
        throw new ApiError(
          415,
          "INVALID_FILE_TYPE",
          "Upload PDF, JPG or PNG files whose contents match their file type.",
        );
      return buffer;
    },
  );
  return {
    fields: { ...(req.body as Record<string, unknown> | undefined) },
    files,
  };
};

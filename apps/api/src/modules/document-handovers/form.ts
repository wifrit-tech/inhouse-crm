import type { Request, Response } from "express";
import multer, { MulterError } from "multer";
import { z } from "zod";
import { HANDOVER_NAME, HANDOVER_RELATIONS, HARD_COPY_DOCUMENTS } from "@crm/shared";
import { ApiError } from "../../lib/errors.js";
import { idList } from "../batches/filters.js";
import { assertSignature } from "./signature-image.js";

/** The pad sends about 20 KB. */
export const MAX_SIGNATURE_BYTES = 200 * 1024;

const schema = z
  .object({
    requestId: z.string().uuid(),
    /** The papers the two people signed for, comma-separated. */
    receiptIds: idList.pipe(z.array(z.string()).min(1).max(HARD_COPY_DOCUMENTS.length)),
    parentName: z.string().trim().regex(HANDOVER_NAME),
    parentRelation: z.enum(HANDOVER_RELATIONS),
  })
  .strict();
export type HandoverForm = z.infer<typeof schema> & { studentSignature: Buffer; parentSignature: Buffer };

const parser = multer({
  storage: multer.memoryStorage(),
  limits: { files: 2, fileSize: MAX_SIGNATURE_BYTES, fields: 4, parts: 6, fieldSize: 4096 },
}).fields([
  { name: "studentSignature", maxCount: 1 },
  { name: "parentSignature", maxCount: 1 },
]);
const MESSAGES: Record<string, string> = {
  parentName: "Write the parent's name in English letters.",
  parentRelation: "Choose who signs: the father or the mother.",
  receiptIds: "Tick every document that is given back.",
};

/** Reads the form. Call it only after checking the permission, so nobody else can send files. */
export const readHandoverForm = async (req: Request, res: Response): Promise<HandoverForm> => {
  await new Promise<void>((resolve, reject) =>
    parser(req, res, (error?: unknown) => {
      if (!error) return resolve();
      const tooLarge = error instanceof MulterError && error.code === "LIMIT_FILE_SIZE";
      reject(
        tooLarge
          ? new ApiError(413, "FILE_TOO_LARGE", "A signature is too large. Clear it, sign again and submit.")
          : new ApiError(400, "VALIDATION_ERROR", "The form could not be read. Refresh the page and try again."),
      );
    }),
  );
  const parsed = schema.safeParse({ ...(req.body as Record<string, unknown> | undefined) });
  if (!parsed.success)
    throw new ApiError(400, "VALIDATION_ERROR", MESSAGES[String(parsed.error.issues[0]?.path[0])] ?? "The form could not be read. Refresh the page and try again.");
  const files = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
  const signature = (name: "studentSignature" | "parentSignature", whose: string) => {
    const file = files[name]?.[0]?.buffer;
    if (!file?.length) throw new ApiError(400, "SIGNATURE_REQUIRED", `${whose} is missing. Both the student and a parent must sign.`);
    assertSignature(file, whose);
    return file;
  };
  return {
    ...parsed.data,
    studentSignature: signature("studentSignature", "The student's signature"),
    parentSignature: signature("parentSignature", "The parent's signature"),
  };
};

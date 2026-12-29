import { createHash } from "node:crypto";
import { basename } from "node:path";
import Busboy from "busboy";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { Router, type Request, type RequestHandler } from "express";
import {
  leadIdParamSchema,
  leadImportDynamicConfigSchema,
  leadImportOptionsSchema,
} from "@crm/shared";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { withLeadPermission } from "./auth.js";
import {
  confirmDynamicLeadImport,
  createDynamicLeadImportDraft,
  getLeadImportErrorsCsv,
  getLeadImportJob,
  getLeadImportReferenceData,
  listLeadImportJobs,
  previewDynamicLeadImport,
  queueLeadImport,
  registerStudent,
  updateDynamicLeadImportMapping,
  uploadStudentDocument,
} from "./import-service.js";
import {
  MAX_LEAD_IMPORT_FILE_BYTES,
  parseDynamicLeadImportCsv,
  parseLeadImportCsv,
} from "./import-csv.js";
import { triggerLeadImportWorker } from "./import-worker.js";
import { leadErrorHandler, LeadApiError, sendLeadSuccess } from "./http.js";

export const crmLeadImportRouter = Router();

const asyncRoute =
  (handler: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

const uploadLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const auth = (req as AuthRequest).auth;
    return auth
      ? `${auth.organizationId}:${auth.userId}`
      : ipKeyGenerator(req.ip ?? "unknown");
  },
});

const actor = (req: Request) => {
  const auth = (req as AuthRequest).auth!;
  return {
    organizationId: auth.organizationId,
    userId: auth.userId,
    workspaceType: (req as AuthRequest).workspaceType ?? null,
    scope: req.recordScope ?? "NONE",
    ipAddress: req.ip,
    userAgent: req.get("user-agent")?.slice(0, 500),
  } as const;
};

const fileHash = (file: Buffer) => createHash("sha256").update(file).digest("hex");

export const registrationAccess: RequestHandler = (req, _res, next) => {
  if ((req as AuthRequest).workspaceType !== "INTERNAL") {
    next(new LeadApiError(403, "FORBIDDEN", "Student registration is only available in Internal CRM."));
    return;
  }
  next();
};

export const parseLeadImportMultipart = (req: Request) =>
  new Promise<{
    fileName: string;
    file: Buffer;
    fields: Record<string, string>;
    actualFieldName: string;
  }>((resolve, reject) => {
    let settled = false;
    let fileName: string | undefined;
    let actualFieldName: string | undefined;
    let fileChunks: Buffer[] = [];
    let fileSize = 0;
    let fileCount = 0;
    const fields: Record<string, string> = {};
    const fail = (error: LeadApiError) => {
      if (settled) return;
      settled = true;
      if (parser) {
        req.unpipe(parser);
        parser.destroy();
      }
      reject(error);
    };
    let parser: ReturnType<typeof Busboy>;
    try {
      parser = Busboy({
        headers: req.headers,
        limits: {
          files: 1,
          fields: 8,
          parts: 9,
          fieldSize: 4096,
          fileSize: MAX_LEAD_IMPORT_FILE_BYTES,
        },
      });
    } catch {
      reject(new LeadApiError(400, "FILE_REQUIRED", "CSV file is required"));
      return;
    }

    parser.on("file", (fieldName, stream, info) => {
      fileCount += 1;
      if (fieldName !== "file" || fileCount > 1) {
        stream.resume();
        fail(
          new LeadApiError(
            400,
            "FILE_REQUIRED",
            'Upload the CSV using the "file" field',
          ),
        );
        return;
      }
      fileName = info.filename;
      actualFieldName = fieldName;
      stream.on("data", (chunk: Buffer) => {
        fileSize += chunk.length;
        if (fileSize <= MAX_LEAD_IMPORT_FILE_BYTES) fileChunks.push(chunk);
      });
      stream.on("limit", () =>
        fail(
          new LeadApiError(
            413,
            "FILE_TOO_LARGE",
            "File is too large (max 5 MB)",
          ),
        ),
      );
      stream.on("error", () =>
        fail(
          new LeadApiError(
            400,
            "INVALID_FILE_TYPE",
            "CSV upload could not be read",
          ),
        ),
      );
    });
    parser.on("field", (name, value) => {
      fields[name] = value;
    });
    parser.on("filesLimit", () =>
      fail(
        new LeadApiError(
          400,
          "INVALID_FILE_TYPE",
          "Only one CSV file is allowed",
        ),
      ),
    );
    parser.on("fieldsLimit", () =>
      fail(
        new LeadApiError(400, "VALIDATION_ERROR", "Import options are invalid"),
      ),
    );
    parser.on("partsLimit", () =>
      fail(
        new LeadApiError(
          400,
          "VALIDATION_ERROR",
          "Multipart upload has too many fields",
        ),
      ),
    );
    parser.on("error", () =>
      fail(
        new LeadApiError(
          400,
          "INVALID_FILE_TYPE",
          "Multipart upload is malformed",
        ),
      ),
    );
    parser.on("finish", () => {
      if (settled) return;
      if (!fileName || !fileCount) {
        fail(new LeadApiError(400, "FILE_REQUIRED", "CSV file is required"));
        return;
      }
      if (fileSize > MAX_LEAD_IMPORT_FILE_BYTES) {
        fail(
          new LeadApiError(
            413,
            "FILE_TOO_LARGE",
            "File is too large (max 5 MB)",
          ),
        );
        return;
      }
      settled = true;
      resolve({
        fileName,
        file: Buffer.concat(fileChunks),
        fields,
        actualFieldName: actualFieldName ?? "",
      });
    });
    req.pipe(parser);
  });

const parseOptions = (fields: Record<string, string>) => {
  const accepted = new Set([
    "duplicateMode",
    "defaultAssignedToId",
    "dryRun",
  ]);
  const unknown = Object.keys(fields).find((field) => !accepted.has(field));
  if (unknown)
    throw new LeadApiError(
      400,
      "VALIDATION_ERROR",
      "Import options are invalid",
      [{ field: unknown, message: "Unsupported import option" }],
    );
  if (fields.dryRun !== undefined && !["true", "false"].includes(fields.dryRun))
    throw new LeadApiError(
      400,
      "VALIDATION_ERROR",
      "dryRun must be true or false",
      [{ field: "dryRun", message: "Use true or false" }],
    );
  const result = leadImportOptionsSchema.safeParse({
    ...(fields.duplicateMode !== undefined
      ? { duplicateMode: fields.duplicateMode }
      : {}),
    ...(fields.defaultAssignedToId !== undefined
      ? { defaultAssignedToId: fields.defaultAssignedToId }
      : {}),
    ...(fields.dryRun !== undefined
      ? { dryRun: fields.dryRun === "true" }
      : {}),
  });
  if (!result.success)
    throw new LeadApiError(
      400,
      "VALIDATION_ERROR",
      "Import options are invalid",
      result.error.issues.map((issue) => ({
        field: issue.path.join(".") || "options",
        message: issue.message,
      })),
    );
  return result.data;
};

const pageQuery = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const parsePageQuery = (value: unknown) => {
  const parsed = pageQuery.safeParse(value);
  if (!parsed.success)
    throw new LeadApiError(
      400,
      "VALIDATION_ERROR",
      "Pagination is invalid",
      parsed.error.issues.map((issue) => ({
        field: issue.path.join(".") || "query",
        message: issue.message,
      })),
    );
  return parsed.data;
};

const parseJobId = (value: unknown) => {
  const parsed = leadIdParamSchema.safeParse({ id: String(value) });
  if (!parsed.success)
    throw new LeadApiError(400, "VALIDATION_ERROR", "Import job ID is invalid");
  return parsed.data.id;
};

crmLeadImportRouter.post(
  "/import",
  withLeadPermission("leads:import"),
  uploadLimiter,
  asyncRoute(async (req, res) => {
    const upload = await parseLeadImportMultipart(req);
    const safeFileName = basename(
      upload.fileName.replace(/[\r\n\0]/g, ""),
    ).slice(0, 255);
    const options = parseOptions(upload.fields);
    const parsed = parseLeadImportCsv(
      safeFileName,
      upload.file,
      upload.actualFieldName,
    );
    const currentActor = actor(req);
    const result = await queueLeadImport({
      actor: currentActor,
      sourceFileName: safeFileName,
      fileHash: fileHash(upload.file),
      parsedRows: parsed.rows,
      headers: parsed.headers,
      warnings: parsed.warnings,
      options,
    });
    void triggerLeadImportWorker(currentActor.organizationId); // background, response nahi rukega
    sendLeadSuccess(
      res,
      202,
      "Import started. Track progress using the job id",
      result,
    );
  }),
);

const parseDynamicMappingBody = (body: unknown) => {
  const source =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const result = leadImportDynamicConfigSchema.safeParse(source);
  if (!result.success)
    throw new LeadApiError(
      400,
      "VALIDATION_ERROR",
      "Import mapping is invalid",
      result.error.issues.map((issue) => ({
        field: issue.path.join(".") || "mapping",
        message: issue.message,
      })),
    );
  return {
    config: result.data,
    restrictedRequested:
      Object.hasOwn(source, "requiredFields") ||
      Object.hasOwn(source, "phoneValidation"),
  };
};

crmLeadImportRouter.post(
  "/import/analyze",
  withLeadPermission("leads:import"),
  uploadLimiter,
  asyncRoute(async (req, res) => {
    const upload = await parseLeadImportMultipart(req);
    const safeFileName = basename(
      upload.fileName.replace(/[\r\n\0]/g, ""),
    ).slice(0, 255);
    const parsed = parseDynamicLeadImportCsv(
      safeFileName,
      upload.file,
      upload.actualFieldName,
    );
    const result = await createDynamicLeadImportDraft({
      actor: actor(req),
      sourceFileName: safeFileName,
      fileHash: fileHash(upload.file),
      headers: parsed.headers,
      rows: parsed.rows,
      warnings: parsed.warnings,
    });
    sendLeadSuccess(res, 201, "CSV analyzed. Map columns to continue", result);
  }),
);

crmLeadImportRouter.put(
  "/import/drafts/:jobId/mapping",
  withLeadPermission("leads:import"),
  asyncRoute(async (req, res) => {
    const jobId = parseJobId(req.params.jobId);
    const { config, restrictedRequested } = parseDynamicMappingBody(req.body);
    const result = await updateDynamicLeadImportMapping(
      actor(req),
      jobId,
      config,
      restrictedRequested,
    );
    sendLeadSuccess(res, 200, "Import mapping saved", result);
  }),
);

crmLeadImportRouter.post(
  "/import/drafts/:jobId/preview",
  withLeadPermission("leads:import"),
  asyncRoute(async (req, res) => {
    const jobId = parseJobId(req.params.jobId);
    const result = await previewDynamicLeadImport(actor(req), jobId);
    sendLeadSuccess(res, 200, "Import preview generated", result);
  }),
);

crmLeadImportRouter.post(
  "/import/drafts/:jobId/confirm",
  withLeadPermission("leads:import"),
  asyncRoute(async (req, res) => {
    const jobId = parseJobId(req.params.jobId);
    const currentActor = actor(req);
    const result = await confirmDynamicLeadImport(currentActor, jobId);
    void triggerLeadImportWorker(currentActor.organizationId);
    sendLeadSuccess(res, 202, "Import started. Track progress using the job id", result);
  }),
);

crmLeadImportRouter.get(
  "/import/reference-data",
  withLeadPermission("leads:import"),
  asyncRoute(async (req, res) => {
    const result = await getLeadImportReferenceData(actor(req));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="lead-import-reference-data.csv"');
    res.send(result);
  }),
);

crmLeadImportRouter.get(
  "/import/jobs",
  withLeadPermission("leads:import"),
  asyncRoute(async (req, res) => {
    const { page, limit } = parsePageQuery(req.query);
    const result = await listLeadImportJobs(actor(req), page, limit);
    sendLeadSuccess(res, 200, "Import jobs fetched successfully", result);
  }),
);

crmLeadImportRouter.get(
  "/import/jobs/:jobId",
  withLeadPermission("leads:import"),
  asyncRoute(async (req, res) => {
    const jobId = parseJobId(req.params.jobId);
    if (req.query.format === "csv") {
      const csv = await getLeadImportErrorsCsv(actor(req), jobId);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="lead-import-errors-${Date.now()}.csv"`,
      );
      res.send(csv);
      return;
    }
    if (req.query.format !== undefined)
      throw new LeadApiError(400, "VALIDATION_ERROR", "format must be csv");
    const result = await getLeadImportJob(actor(req), jobId);
    sendLeadSuccess(res, 200, "Import job fetched successfully", result);
  }),
);

crmLeadImportRouter.post(
  "/register-student",
  requireAuth,
  registrationAccess,
  asyncRoute(async (req, res) => {
    const { leadId } = req.body ?? {};
    const parsedLeadId = leadIdParamSchema.safeParse({ id: leadId });
    if (!parsedLeadId.success) {
      throw new LeadApiError(
        400,
        "VALIDATION_ERROR",
        "A valid leadId is required",
      );
    }
    const result = await registerStudent(
      actor(req),
      parsedLeadId.data.id,
      actor(req).organizationId,
    );
    sendLeadSuccess(res, 200, "Student registered successfully", result);
  }),
);

crmLeadImportRouter.post(
  "/students/document",
  withLeadPermission("documents:manage"),
  asyncRoute(async (req, res) => {
    const { studentId, docTypeId, kind, fileKey, fileName, mimeType } = req.body as {
      studentId: string;
      docTypeId: string;
      kind: "UPLOAD" | "SCAN" | "TRANSLATION";
      fileKey: string;
      fileName: string;
      mimeType: string;
    };
    if (!studentId || !docTypeId || !kind || !fileKey) {
      throw new LeadApiError(
        400,
        "VALIDATION_ERROR",
        "studentId, docTypeId, kind, and fileKey are required",
      );
    }
    const result = await uploadStudentDocument(
      actor(req),
      studentId,
      docTypeId,
      kind,
      fileKey,
      fileName ?? "",
      mimeType ?? "application/octet-stream",
    );
    sendLeadSuccess(res, 200, "Document uploaded successfully", result);
  }),
);

crmLeadImportRouter.use(leadErrorHandler);

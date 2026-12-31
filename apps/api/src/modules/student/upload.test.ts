import assert from "node:assert/strict";
import test, { after } from "node:test";
import { Readable } from "node:stream";
import { deflateSync } from "node:zlib";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorHandler } from "../../lib/errors.js";

const testStorageRoot = await mkdtemp(join(tmpdir(), "crm-student-docs-"));
const externalStorageRoot = await mkdtemp(
  join(tmpdir(), "crm-student-docs-external-"),
);
after(async () => rm(testStorageRoot, { recursive: true, force: true }));
after(async () => rm(externalStorageRoot, { recursive: true, force: true }));
process.env.STUDENT_UPLOAD_DIR = testStorageRoot;
const {
  MAX_STUDENT_DOCUMENT_BYTES,
  detectStudentDocumentType,
  getParsedStudentDocument,
  parseStudentDocumentUpload,
  parseSingleFile,
  readStudentPreviewFile,
  readLegacyStudentDocumentForImport,
  resolveStudentFile,
  sendStudentPreview,
} = await import("./upload.js");
const { canStaffViewStudentDocument } = await import("./student-access.js");

const boundary = "student-document-test-boundary";
const multipartRequest = (
  file: Buffer,
  filename: string,
  mimeType = "application/octet-stream",
) => {
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const request = Readable.from([body]) as Readable & {
    headers: Record<string, string>;
  };
  request.headers = {
    "content-type": `multipart/form-data; boundary=${boundary}`,
  };
  return request;
};
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngCrc32 = (data: Buffer) => {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};
const pngChunk = (type: string, data: Buffer) => {
  const typeBytes = Buffer.from(type);
  const chunk = Buffer.concat([typeBytes, data]);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(pngCrc32(chunk));
  return Buffer.concat([header, chunk, checksum]);
};
const validPng = Buffer.concat([
  pngSignature,
  pngChunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
  pngChunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 255]))),
  pngChunk("IEND", Buffer.alloc(0)),
]);
const pdfSignature = Buffer.from("%PDF-1.7\n");
const validPdf = (() => {
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1 1] /Contents 4 0 R >>\nendobj\n",
    "4 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n",
  ];
  let content = "%PDF-1.4\n";
  const offsets = objects.map((object) => {
    const offset = Buffer.byteLength(content);
    content += object;
    return offset;
  });
  const xrefOffset = Buffer.byteLength(content);
  content += `xref\n0 5\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(content);
})();
const parseStudentDocument = (file: Buffer, name: string) =>
  parseSingleFile(multipartRequest(file, name) as never, {
    maxBytes: MAX_STUDENT_DOCUMENT_BYTES,
    studentDocument: true,
  });

test("student-uploaded documents at or below 200 KB are accepted by signature", async () => {
  const atLimit = Buffer.concat([
    validPdf,
    Buffer.alloc(MAX_STUDENT_DOCUMENT_BYTES - validPdf.length),
  ]);
  const pdf = await parseStudentDocument(atLimit, "record.pdf");
  assert.equal(pdf.mimeType, "application/pdf");
  const png = await parseStudentDocument(validPng, "photo.png");
  assert.equal(png.mimeType, "image/png");
});

test("student-uploaded documents larger than 200 KB are rejected", async () => {
  const oversized = Buffer.concat([
    pdfSignature,
    Buffer.alloc(MAX_STUDENT_DOCUMENT_BYTES),
  ]);
  await assert.rejects(
    parseStudentDocument(oversized, "large.pdf"),
    (error: { status?: number; message?: string }) =>
      error.status === 413 && /200 KB/.test(error.message ?? ""),
  );
});

const postStudentDocumentThroughMemoryUpload = async (
  file: Buffer,
  fileName: string,
) => {
  const app = express();
  app.post("/upload", parseStudentDocumentUpload, (req, res) => {
    const upload = getParsedStudentDocument(req);
    res
      .status(201)
      .json({
        fileName: upload.fileName,
        mimeType: upload.mimeType,
        size: upload.file.length,
      });
  });
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const form = new FormData();
    form.set("file", new Blob([Uint8Array.from(file)]), fileName);
    form.set("kind", "UPLOAD");
    return await fetch(`http://127.0.0.1:${address.port}/upload`, {
      method: "POST",
      body: form,
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
};

test("student route memory upload accepts valid signature and does not require disk storage", async () => {
  const response = await postStudentDocumentThroughMemoryUpload(
    validPng,
    "photo.png",
  );
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    fileName: "photo.png",
    mimeType: "image/png",
    size: validPng.length,
  });
});

test("student route memory upload rejects oversize and spoofed files", async () => {
  const oversized = Buffer.concat([
    pdfSignature,
    Buffer.alloc(MAX_STUDENT_DOCUMENT_BYTES),
  ]);
  const tooLargeResponse = await postStudentDocumentThroughMemoryUpload(
    oversized,
    "large.pdf",
  );
  assert.equal(tooLargeResponse.status, 413);
  const tooLargePayload = (await tooLargeResponse.json()) as {
    message?: string;
  };
  assert.match(tooLargePayload.message ?? "", /200 KB/);

  const spoofedResponse = await postStudentDocumentThroughMemoryUpload(
    Buffer.from("MZ executable"),
    "invoice.pdf",
  );
  assert.equal(spoofedResponse.status, 415);
});

test("a PDF extension cannot disguise an executable signature", async () => {
  const executable = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(128)]);
  await assert.rejects(
    parseStudentDocument(executable, "invoice.pdf"),
    (error: { status?: number; reason?: string }) =>
      error.status === 415 && error.reason === "INVALID_FILE_TYPE",
  );
});

test("server accepts the exact supported student document signatures", () => {
  assert.equal(detectStudentDocumentType(pdfSignature)?.extension, ".pdf");
  assert.equal(detectStudentDocumentType(pngSignature)?.extension, ".png");
  assert.equal(
    detectStudentDocumentType(Buffer.from([0xff, 0xd8, 0xff, 0]))?.extension,
    ".jpg",
  );
  assert.equal(
    detectStudentDocumentType(
      Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.from("WordDocument0Table"),
      ]),
    )?.extension,
    ".doc",
  );
  assert.equal(
    detectStudentDocumentType(
      Buffer.concat([
        Buffer.from("PK\x03\x04"),
        Buffer.from("[Content_Types].xml word/document.xml"),
      ]),
    )?.extension,
    ".docx",
  );
  assert.equal(detectStudentDocumentType(Buffer.from("not a document")), null);
});

test("staff document access denies other students, tenants, and unassigned counsellors", () => {
  const assignedCounsellor = {
    organizationId: "org-a",
    userId: "staff-a",
    role: "COUNSELLOR",
    studentId: "student-a",
  };
  const student = {
    id: "student-a",
    organizationId: "org-a",
    assignedCounsellorId: "staff-a",
  };
  assert.equal(canStaffViewStudentDocument(assignedCounsellor, student), true);
  assert.equal(
    canStaffViewStudentDocument(
      { ...assignedCounsellor, studentId: "student-b" },
      student,
    ),
    false,
  );
  assert.equal(
    canStaffViewStudentDocument(
      { ...assignedCounsellor, organizationId: "org-b" },
      student,
    ),
    false,
  );
  assert.equal(
    canStaffViewStudentDocument(
      { ...assignedCounsellor, userId: "staff-b" },
      student,
    ),
    false,
  );
  assert.equal(
    canStaffViewStudentDocument(assignedCounsellor, {
      ...student,
      assignedCounsellorId: "staff-b",
    }),
    false,
  );
  assert.equal(
    canStaffViewStudentDocument(
      { ...assignedCounsellor, userId: "staff-b" },
      { ...student, assignedCounsellorId: "staff-b" },
    ),
    true,
  );
  assert.equal(
    canStaffViewStudentDocument(
      { ...assignedCounsellor, role: "CRM_ORGANIZATION_ADMIN" },
      { ...student, assignedCounsellorId: null },
    ),
    true,
  );
});

test("staff list, detail, and document endpoints enforce assigned counsellor scope across reassignment", async () => {
  process.env.JWT_ACCESS_SECRET =
    "test-access-secret-that-is-long-enough-for-signing";
  process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/crm_permissions_test";
  process.env.JWT_REFRESH_SECRET ??=
    "test-refresh-secret-that-is-long-enough-for-signing";
  process.env.JWT_PLATFORM_ACCESS_SECRET ??=
    "test-platform-secret-that-is-long-enough-for-signing";
  process.env.MFA_CHALLENGE_SECRET ??=
    "test-mfa-challenge-secret-is-long-enough";
  process.env.WEB_ORIGIN ??= "http://localhost:3000";
  process.env.MFA_ENCRYPTION_KEY ??= "test-mfa-encryption-key-is-long-enough";
  process.env.SMTP_HOST ??= "localhost";
  process.env.SMTP_PORT ??= "25";
  process.env.SMTP_SECURE ??= "false";
  process.env.SMTP_USER ??= "test@example.com";
  process.env.SMTP_PASS ??= "test";
  process.env.SMTP_SENDER_EMAIL ??= "test@example.com";
  process.env.SMTP_SENDER_NAME ??= "Test";
  const prisma = await import("../../lib/prisma.js");
  const tokens = await import("../../lib/tokens.js");
  const { studentStaffRouter } = await import("./staff-routes.js");
  const originalUserFindFirst = prisma.tenantPrisma.user.findFirst;
  const originalRefreshFindFirst = prisma.tenantPrisma.refreshToken.findFirst;
  const originalTransaction = (prisma.prisma as any).$transaction;
  const originalFindFirst = prisma.tenantPrisma.student.findFirst;
  const originalFindMany = prisma.tenantPrisma.student.findMany;
  const originalCount = prisma.tenantPrisma.student.count;
  const originalDocumentFindFirst =
    prisma.tenantPrisma.studentDocument.findFirst;
  let assignedTo = "counsellor-a";
  let listed: Array<{
    id: string;
    fullName: string;
    registrationId: string;
    email: null;
    phone: string;
    createdAt: Date;
    cancelledAt: null;
    lead: { course: null; assignedTo: { id: string; name: string } };
  }> = [];
  const all = [
    {
      id: "student-a",
      fullName: "Ada One",
      registrationId: "REG-A",
      email: null,
      phone: "111",
      createdAt: new Date("2026-01-02T00:00:00Z"),
      cancelledAt: null,
      lead: { course: null, assignedTo: { id: "counsellor-a", name: "A" } },
    },
    {
      id: "student-b",
      fullName: "Ben Two",
      registrationId: "REG-B",
      email: null,
      phone: "222",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      cancelledAt: null,
      lead: { course: null, assignedTo: { id: "counsellor-b", name: "B" } },
    },
  ];
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use("/api/organization/students", studentStaffRouter);
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    (prisma.tenantPrisma.user as any).findFirst = async ({ where }: any) => ({
      id: where.id,
      role: "COUNSELLOR",
      permissionMode: "INHERIT",
      customPermissions: [{ permissionId: "students:read", effect: "ALLOW" }],
      organization: { status: "ACTIVE", workspaceType: "INTERNAL" },
    });
    (prisma.tenantPrisma.refreshToken as any).findFirst = async () => ({
      id: "session",
      user: {
        status: "ACTIVE",
        organization: { status: "ACTIVE", workspaceType: "INTERNAL" },
      },
    });
    (prisma.prisma as any).$transaction = async (callback: any) =>
      callback({
        $executeRaw: async () => {},
        payment: { findMany: async () => [] },
        studentRefund: { findMany: async () => [] },
        paymentAttempt: { aggregate: async () => ({ _sum: { amount: null } }) },
        paymentLink: { aggregate: async () => ({ _sum: { amount: null } }) },
        refreshToken: {
          findFirst: async () => ({
            id: "session",
            user: {
              status: "ACTIVE",
              organization: { status: "ACTIVE", workspaceType: "INTERNAL" },
            },
          }),
        },
      });
    (prisma.tenantPrisma.student as any).findMany = async ({
      where,
      skip,
      take,
    }: any) => {
      let rows = all.filter(
        (s) =>
          where.organizationId === "org-a" &&
          (where.OR
            ? s.fullName
                .toLowerCase()
                .includes(where.OR[0].fullName.contains.toLowerCase()) ||
              s.phone.includes(where.OR[1].phone.contains) ||
              s.registrationId
                .toLowerCase()
                .includes(where.OR[2].registrationId.contains.toLowerCase())
            : true) &&
          (s.lead.assignedTo.id === where.lead?.assignedToId || !where.lead),
      );
      rows = rows
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(skip, skip + take);
      listed = rows as typeof listed;
      return rows;
    };
    (prisma.tenantPrisma.student as any).count = async () => listed.length;
    (prisma.tenantPrisma.student as any).findFirst = async ({ where }: any) => {
      const student = all.find(
        (s) =>
          s.id === where.id &&
          s.lead.assignedTo.id === where.lead?.assignedToId,
      );
      return student
        ? {
            ...student,
            firstName: "",
            middleName: null,
            lastName: null,
            gender: null,
            dob: null,
            address: null,
            district: null,
            pinCode: null,
            hsPassYear: null,
            hsMarks: null,
            neetScore: null,
            branch: null,
            user: null,
            documents: [],
            paymentLinks: [],
            payments: [],
          }
        : null;
    };
    (prisma.tenantPrisma.studentDocument as any).findFirst = async ({
      where,
    }: any) => {
      const student = all.find(
        (s) =>
          s.id === where.studentId &&
          s.lead.assignedTo.id === where.student.lead.assignedToId,
      );
      return student
        ? {
            storageProvider: "CLOUDINARY",
            fileKey: null,
            cloudinaryPublicId: "private",
            cloudinaryResourceType: "image",
            cloudinaryFormat: "pdf",
            student: {
              id: student.id,
              organizationId: where.organizationId,
              lead: { assignedToId: student.lead.assignedTo.id },
            },
          }
        : null;
    };
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = async (path: string, userId: string) => {
      const token = jwt.sign(
        {
          userId,
          organizationId: "org-a",
          role: "COUNSELLOR",
          sessionId: "session",
          purpose: "crm-access",
        },
        process.env.JWT_ACCESS_SECRET!,
        { algorithm: "HS256", issuer: "crm-api", audience: "crm-web" },
      );
      return fetch(`http://127.0.0.1:${address.port}${path}`, {
        headers: { cookie: `crm_access=${token}` },
      });
    };
    const first = await request(
      "/api/organization/students?search=ada&page=1&pageSize=1",
      "counsellor-a",
    );
    assert.equal(first.status, 200);
    let payload = (await first.json()) as any;
    assert.deepEqual(
      payload.data.map((s: any) => s.id),
      ["student-a"],
    );
    assert.equal(payload.data[0].createdAt, all[0].createdAt.toISOString());
    const secondPage = await request(
      "/api/organization/students?page=2&pageSize=1",
      "counsellor-a",
    );
    payload = (await secondPage.json()) as any;
    assert.deepEqual(payload.data, []);
    assert.equal(
      (await request("/api/organization/students/student-b", "counsellor-a"))
        .status,
      404,
    );
    assert.equal(
      (
        await request(
          "/api/organization/students/student-a/documents/doc-a/file",
          "counsellor-a",
        )
      ).status,
      503,
    );
    assignedTo = "counsellor-b";
    all[0]!.lead.assignedTo.id = assignedTo;
    const reassignedList = await request(
      "/api/organization/students?page=1&pageSize=10",
      "counsellor-a",
    );
    payload = (await reassignedList.json()) as any;
    assert.deepEqual(payload.data, []);
    assert.equal(
      (await request("/api/organization/students/student-a", "counsellor-a"))
        .status,
      404,
    );
    assert.equal(
      (
        await request(
          "/api/organization/students/student-a/documents/doc-a/file",
          "counsellor-a",
        )
      ).status,
      404,
    );
    assert.equal(
      (await request("/api/organization/students/student-a", "counsellor-b"))
        .status,
      200,
    );
  } finally {
    (prisma.tenantPrisma.user as any).findFirst = originalUserFindFirst;
    (prisma.tenantPrisma.refreshToken as any).findFirst =
      originalRefreshFindFirst;
    (prisma.prisma as any).$transaction = originalTransaction;
    (prisma.tenantPrisma.student as any).findFirst = originalFindFirst;
    (prisma.tenantPrisma.student as any).findMany = originalFindMany;
    (prisma.tenantPrisma.student as any).count = originalCount;
    (prisma.tenantPrisma.studentDocument as any).findFirst =
      originalDocumentFindFirst;
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("duplicate country ISO codes are translated to a clear conflict response", async () => {
  const { countryCreateConflict } = await import("./staff-routes.js");
  const app = express();
  app.get("/duplicate-country", (_req, res, next) =>
    next(countryCreateConflict({ code: "P2002" })),
  );
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(
      `http://127.0.0.1:${address.port}/duplicate-country`,
    );
    assert.equal(response.status, 409);
    assert.equal(
      ((await response.json()) as { message: string }).message,
      "This country already exists",
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
test("student and staff preview endpoints require an authenticated session", async () => {
  const [{ studentRouter }, { studentStaffRouter }] = await Promise.all([
    import("./routes.js"),
    import("./staff-routes.js"),
  ]);
  const app = express();
  app.use(cookieParser());
  app.use("/api/student", studentRouter);
  app.use("/api/organization/students", studentStaffRouter);
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const paths = [
      "/api/student/me/documents/document-a/file",
      "/api/organization/students/student-a/documents/document-a/file",
    ];
    for (const path of paths) {
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`);
      assert.equal(response.status, 401, path);
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("legacy previews over 200 KB are served inline and database paths cannot traverse storage", async () => {
  const fileKey = "student/org-a/student-a/documents/legacy.pdf";
  const absolutePath = join(testStorageRoot, ...fileKey.split("/"));
  await mkdir(join(absolutePath, ".."), { recursive: true });
  const legacyPdf = Buffer.concat([
    pdfSignature,
    Buffer.alloc(MAX_STUDENT_DOCUMENT_BYTES + 1),
  ]);
  await writeFile(absolutePath, legacyPdf);
  const preview = await readStudentPreviewFile(fileKey);
  assert.ok(preview);
  assert.equal(preview.mimeType, "application/pdf");
  assert.equal(preview.file.length, legacyPdf.length);
  let headers: Record<string, string> = {};
  let served: Buffer | undefined;
  await sendStudentPreview(
    {
      set: (values: Record<string, string>) => {
        headers = values;
        return undefined as never;
      },
      send: (value: Buffer) => {
        served = value;
        return undefined as never;
      },
    } as never,
    fileKey,
  );
  assert.deepEqual(headers, {
    "Content-Type": "application/pdf",
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  assert.equal(served?.length, legacyPdf.length);
  assert.equal(resolveStudentFile("../outside.pdf"), null);
});

test("lead-import file keys reject traversal and another organization's path", async () => {
  const orgFileKey = "student/org-b/student-b/documents/source.pdf";
  const orgFilePath = join(testStorageRoot, ...orgFileKey.split("/"));
  await mkdir(join(orgFilePath, ".."), { recursive: true });
  await writeFile(orgFilePath, validPdf);
  assert.equal(
    await readLegacyStudentDocumentForImport(
      "student/org-a/student-a/documents/../../org-b/student-b/documents/source.pdf",
      "org-a",
      "student-a",
    ),
    null,
  );
  assert.equal(
    await readLegacyStudentDocumentForImport(orgFileKey, "org-a", "student-a"),
    null,
  );
  assert.equal(
    await readLegacyStudentDocumentForImport(
      join(testStorageRoot, orgFileKey),
      "org-a",
      "student-a",
    ),
    null,
  );
  const valid = await readLegacyStudentDocumentForImport(
    "student/org-b/student-b/documents/source.pdf",
    "org-b",
    "student-b",
  );
  assert.equal(valid?.mimeType, "application/pdf");
});

test("lead-import file keys reject symlink escapes", async (t) => {
  const externalFile = join(externalStorageRoot, "outside.pdf");
  await writeFile(externalFile, validPdf);
  const linkKey = "student/org-a/student-a/documents/linked.pdf";
  const linkPath = join(testStorageRoot, ...linkKey.split("/"));
  await mkdir(join(linkPath, ".."), { recursive: true });
  try {
    await symlink(externalFile, linkPath);
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code === "EPERM" ||
      (error as NodeJS.ErrnoException).code === "EACCES"
    ) {
      t.skip("This Windows environment does not permit creating symlinks.");
      return;
    }
    throw error;
  }
  assert.equal(
    await readLegacyStudentDocumentForImport(linkKey, "org-a", "student-a"),
    null,
  );
});

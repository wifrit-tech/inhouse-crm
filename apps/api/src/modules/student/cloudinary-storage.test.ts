import assert from "node:assert/strict";
import test from "node:test";
import { Writable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import {
  assertCloudinaryConfigured,
  sendCloudinaryStudentPreview,
  uploadStudentDocumentToCloudinary,
} from "./cloudinary-storage.js";

test("Cloudinary uploads use authenticated delivery and generated IDs for image and raw files", async (t) => {
  const original = {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
    CLOUDINARY_FOLDER: process.env.CLOUDINARY_FOLDER,
  };
  t.after(() => {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  process.env.CLOUDINARY_FOLDER = "crm/dev";
  const options: Array<Record<string, unknown>> = [];
  let nextFormat = "jpg";
  t.mock.method(cloudinary.uploader, "upload_stream", ((
    uploadOptions: Record<string, unknown>,
    callback: (error: Error | null, result?: unknown) => void,
  ) => {
    options.push(uploadOptions);
    const output = new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    });
    output.on("finish", () =>
      callback(null, {
        public_id: uploadOptions.public_id,
        resource_type: uploadOptions.resource_type,
        format: nextFormat,
        bytes: 4,
        etag: "verified-checksum",
      }),
    );
    return output;
  }) as never);
  const jpg = await uploadStudentDocumentToCloudinary({
    organizationId: "org-a",
    studentId: "student-a",
    fileName: "my-photo.jpg",
    file: Buffer.from([0xff, 0xd8, 0xff, 0]),
    extension: ".jpg",
  });
  nextFormat = "png";
  const png = await uploadStudentDocumentToCloudinary({
    organizationId: "org-a",
    studentId: "student-a",
    fileName: "my-photo.png",
    file: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    extension: ".png",
  });
  nextFormat = "pdf";
  const pdf = await uploadStudentDocumentToCloudinary({
    organizationId: "org-a",
    studentId: "student-a",
    fileName: "private.pdf",
    file: Buffer.from("%PDF-1.4"),
    extension: ".pdf",
  });
  assert.equal(options[0].type, "authenticated");
  assert.equal(options[0].resource_type, "image");
  assert.equal(options[1].type, "authenticated");
  assert.equal(options[1].resource_type, "image");
  assert.equal(options[2].type, "authenticated");
  assert.equal(options[2].resource_type, "raw");
  assert.match(String(options[0].public_id), /^crm\/dev\/org-a\/student-a\//);
  assert.match(
    String(options[2].public_id),
    /^crm\/dev\/org-a\/student-a\/.+\.pdf$/,
  );
  assert.doesNotMatch(String(options[0].public_id), /my-photo/);
  assert.equal(jpg.checksum, "verified-checksum");
  assert.equal(png.storageProvider, "CLOUDINARY");
  assert.equal(pdf.storageProvider, "CLOUDINARY");
});

test("oversized files and missing Cloudinary configuration fail before SDK upload", async (t) => {
  const original = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
    folder: process.env.CLOUDINARY_FOLDER,
  };
  t.after(() => {
    for (const [name, value] of Object.entries({
      CLOUDINARY_CLOUD_NAME: original.cloudName,
      CLOUDINARY_API_KEY: original.apiKey,
      CLOUDINARY_API_SECRET: original.apiSecret,
      CLOUDINARY_FOLDER: original.folder,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  delete process.env.CLOUDINARY_FOLDER;
  assert.throws(
    assertCloudinaryConfigured,
    /CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, and CLOUDINARY_FOLDER/,
  );
  let called = false;
  t.mock.method(cloudinary.uploader, "upload_stream", (() => {
    called = true;
    throw new Error("must not call SDK");
  }) as never);
  await assert.rejects(
    uploadStudentDocumentToCloudinary({
      organizationId: "org-a",
      studentId: "student-a",
      fileName: "large.pdf",
      file: Buffer.alloc(10 * 1024 * 1024 + 1, 0x25),
      extension: ".pdf",
    }),
    (error: { status?: number }) => error.status === 413,
  );
  assert.equal(called, false);
  await assert.rejects(
    uploadStudentDocumentToCloudinary({
      organizationId: "org-a",
      studentId: "student-a",
      fileName: "small.pdf",
      file: Buffer.from("%PDF-1.4"),
      extension: ".pdf",
    }),
    (error: { status?: number; reason?: string }) =>
      error.status === 503 && error.reason === "STORAGE_NOT_CONFIGURED",
  );
  assert.equal(called, false);
});

test("Cloudinary previews use expiring authenticated URLs and safe inline headers", async (t) => {
  const original = {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
    CLOUDINARY_FOLDER: process.env.CLOUDINARY_FOLDER,
  };
  t.after(() => {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  process.env.CLOUDINARY_FOLDER = "crm/dev";
  let downloadOptions: Record<string, unknown> | undefined;
  let requestedUrl = "";
  t.mock.method(cloudinary.utils, "private_download_url", ((
    _publicId: string,
    _format: string,
    options: Record<string, unknown>,
  ) => {
    downloadOptions = options;
    return "https://signed.example/private";
  }) as never);
  t.mock.method(globalThis, "fetch", (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    requestedUrl = String(input);
    assert.ok(init?.signal);
    return new Response(Buffer.from("%PDF-1.4\n"), { status: 200 });
  }) as never);
  let headers: Record<string, string> = {};
  let body: Buffer | undefined;
  await sendCloudinaryStudentPreview(
    {
      set: (values: Record<string, string>) => {
        headers = values;
        return undefined as never;
      },
      send: (value: Buffer) => {
        body = value;
        return undefined as never;
      },
    } as never,
    {
      cloudinaryPublicId: "crm/dev/org-a/student-a/doc.pdf",
      cloudinaryResourceType: "raw",
      cloudinaryFormat: "pdf",
    },
  );
  assert.equal(requestedUrl, "https://signed.example/private");
  assert.equal(downloadOptions?.type, "authenticated");
  assert.equal(downloadOptions?.attachment, false);
  assert.ok(
    Number(downloadOptions?.expires_at) > Math.floor(Date.now() / 1000),
  );
  assert.deepEqual(headers, {
    "Content-Type": "application/pdf",
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  });
  assert.equal(body?.toString("ascii", 0, 5), "%PDF-");
});

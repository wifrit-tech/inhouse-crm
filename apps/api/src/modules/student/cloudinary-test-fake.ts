import { Writable } from "node:stream";
import type { TestContext } from "node:test";
import { v2 as cloudinary } from "cloudinary";

const SETTINGS = { CLOUDINARY_CLOUD_NAME: "test-cloud", CLOUDINARY_API_KEY: "test-key", CLOUDINARY_API_SECRET: "test-secret", CLOUDINARY_FOLDER: "crm/test" };

/** For tests only: keeps "Cloudinary" files in memory, so no test reaches the real account. */
export const useFakeCloudinary = (t: TestContext) => {
  const files = new Map<string, Buffer>();
  const fake = {
    files,
    failUploads: false,
    /** Runs while an upload is in progress. */
    duringUpload: undefined as (() => Promise<unknown>) | undefined,
  };
  const original = Object.fromEntries(Object.keys(SETTINGS).map((key) => [key, process.env[key]]));
  Object.assign(process.env, SETTINGS);
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  t.mock.method(cloudinary.uploader, "upload_stream", ((options: any, done: (error: Error | null, result?: unknown) => void) => {
    const chunks: Buffer[] = [];
    const output = new Writable({ write: (chunk, _encoding, next) => { chunks.push(chunk); next(); } });
    output.on("finish", async () => {
      await fake.duringUpload?.();
      if (fake.failUploads) return done(new Error("Upload failed"));
      if (options.type !== "authenticated") return done(new Error("Files must be private"));
      // Like the real service, overwrite: false keeps the first file.
      if (!files.has(options.public_id)) files.set(options.public_id, Buffer.concat(chunks));
      const file = files.get(options.public_id)!;
      const format = options.resource_type === "raw" ? undefined : file[0] === 0xff ? "jpg" : "png";
      done(null, { public_id: options.public_id, resource_type: options.resource_type, format, bytes: file.length, etag: "checksum" });
    });
    return output;
  }) as never);
  t.mock.method(cloudinary.uploader, "destroy", (async (publicId: string) => ({ result: files.delete(publicId) ? "ok" : "not found" })) as never);
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "api.cloudinary.com") return realFetch(input, init);
    const file = url.searchParams.get("signature") && files.get(url.searchParams.get("public_id") ?? "");
    return file ? new Response(new Uint8Array(file)) : new Response(null, { status: 404 });
  }) as never);
  return fake;
};

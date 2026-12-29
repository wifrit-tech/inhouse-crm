import assert from "node:assert/strict";
import test from "node:test";
import { parseStoredFileKey, toStoredFileKey } from "./stored-file.js";

test("a stored file key keeps the Cloudinary details, and other values are local paths", () => {
  const asset = { storageProvider: "CLOUDINARY", cloudinaryPublicId: "crm/dev/org/student/file:1.pdf", cloudinaryResourceType: "raw", cloudinaryFormat: "pdf", sizeBytes: 1, checksum: null } as const;
  const { cloudinaryPublicId, cloudinaryResourceType, cloudinaryFormat } = asset;
  assert.deepEqual(parseStoredFileKey(toStoredFileKey(asset)), { cloudinaryPublicId, cloudinaryResourceType, cloudinaryFormat });
  for (const fileKey of ["", "none", "student/org/student/payments/proof.pdf", "cloudinary:video:mp4:x"])
    assert.equal(parseStoredFileKey(fileKey), null);
});

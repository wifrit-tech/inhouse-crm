CREATE TYPE "StudentDocumentStorageProvider" AS ENUM ('LOCAL', 'CLOUDINARY');

ALTER TABLE "StudentDocument"
  ALTER COLUMN "fileKey" DROP NOT NULL,
  ADD COLUMN "storageProvider" "StudentDocumentStorageProvider" NOT NULL DEFAULT 'LOCAL',
  ADD COLUMN "cloudinaryPublicId" TEXT,
  ADD COLUMN "cloudinaryResourceType" TEXT,
  ADD COLUMN "cloudinaryFormat" TEXT,
  ADD COLUMN "sizeBytes" INTEGER,
  ADD COLUMN "checksum" TEXT;

ALTER TABLE "StudentDocument"
  ADD CONSTRAINT "StudentDocument_storage_location_check"
  CHECK (
    ("storageProvider" = 'LOCAL' AND "fileKey" IS NOT NULL)
    OR
    ("storageProvider" = 'CLOUDINARY'
      AND "cloudinaryPublicId" IS NOT NULL
      AND "cloudinaryResourceType" IS NOT NULL)
  );

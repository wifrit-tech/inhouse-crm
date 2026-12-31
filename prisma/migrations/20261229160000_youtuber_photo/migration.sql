-- Profile photo of a YouTuber, stored as a private file. Existing rows have none.
ALTER TABLE "YouTuber" ADD COLUMN "photoFileKey" TEXT;

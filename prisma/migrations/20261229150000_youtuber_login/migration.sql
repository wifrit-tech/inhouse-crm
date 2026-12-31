-- YouTuber login. Everything is an addition without a required value, so existing YouTuber rows keep working without a
-- login. The table already has forced row level security and its grants.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'YOUTUBER';

ALTER TABLE "YouTuber"
  ADD COLUMN "userId" TEXT,
  ADD COLUMN "stateId" TEXT,
  ADD CONSTRAINT "YouTuber_userId_organizationId_fkey" FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "YouTuber_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "State"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "YouTuber_userId_organizationId_key" ON "YouTuber"("userId", "organizationId");

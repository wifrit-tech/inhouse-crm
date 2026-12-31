-- Leads that came from a YouTuber. Existing leads keep their source.
ALTER TYPE "LeadSourceKind" ADD VALUE IF NOT EXISTS 'YOUTUBE';

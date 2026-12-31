-- Leads from Instagram and Facebook pages. Paid leads from Meta forms keep the META_ADS source.
ALTER TYPE "LeadSourceKind" ADD VALUE IF NOT EXISTS 'INSTAGRAM';
ALTER TYPE "LeadSourceKind" ADD VALUE IF NOT EXISTS 'FACEBOOK';

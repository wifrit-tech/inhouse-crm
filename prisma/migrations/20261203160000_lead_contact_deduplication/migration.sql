-- Backfill canonical India phone keys and normalized email keys before constraints.
WITH normalized AS (
  SELECT "id", "organizationId", "normalizedPhone", "normalizedEmail",
    regexp_replace(coalesce("phone", ''), '[^0-9]', '', 'g') AS digits,
    lower(trim(coalesce("email", ''))) AS email_key
  FROM "Lead"
)
UPDATE "Lead" l SET
  "normalizedPhone" = CASE
    WHEN length(regexp_replace(n.digits, '^0+', '')) = 10 THEN '91' || regexp_replace(n.digits, '^0+', '')
    WHEN length(regexp_replace(n.digits, '^0+', '')) = 12 AND left(regexp_replace(n.digits, '^0+', ''), 2) = '91' THEN regexp_replace(n.digits, '^0+', '')
    ELSE nullif(regexp_replace(n.digits, '^0+', ''), '')
  END,
  "normalizedEmail" = nullif(n.email_key, '')
FROM normalized n WHERE l."id" = n."id" AND l."organizationId" = n."organizationId";

CREATE UNIQUE INDEX "Lead_organizationId_normalizedPhone_key"
  ON "Lead"("organizationId", "normalizedPhone");
CREATE UNIQUE INDEX "Lead_organizationId_normalizedEmail_key"
  ON "Lead"("organizationId", "normalizedEmail");

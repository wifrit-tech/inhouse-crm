DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Lead"
    WHERE "neetScore" IS NOT NULL
      AND (
        "neetScore"::text IN ('NaN', 'Infinity', '-Infinity')
        OR
        "neetScore" < 0
        OR "neetScore" > 720
        OR "neetScore"::numeric <> trunc("neetScore"::numeric)
      )
  ) THEN
    RAISE EXCEPTION 'Lead.neetScore contains a value incompatible with INTEGER 0..720';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Lead"
    WHERE "hsScore" IS NOT NULL
      AND (
        "hsScore"::text IN ('NaN', 'Infinity', '-Infinity')
        OR
        "hsScore" < 0
        OR "hsScore" > 100
        OR "hsScore"::numeric <> round("hsScore"::numeric, 2)
      )
  ) THEN
    RAISE EXCEPTION 'Lead.hsScore contains a value incompatible with DECIMAL(5,2) 0..100';
  END IF;
END $$;

ALTER TABLE "Lead"
  ALTER COLUMN "dateOfBirth" TYPE DATE USING "dateOfBirth"::date,
  ALTER COLUMN "neetScore" TYPE INTEGER USING "neetScore"::integer,
  ALTER COLUMN "hsScore" TYPE DECIMAL(5,2) USING "hsScore"::numeric(5,2);

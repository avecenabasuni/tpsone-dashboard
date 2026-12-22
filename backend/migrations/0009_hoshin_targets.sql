-- Targets per month plus the Hoshin Plan columns. Quarters stay readable as generated columns.
-- Array positions are January..December of the target year.

-- Loose brand match: "DELL-ISG", "Dell ISG" and "dell isg" are the same brand.
CREATE FUNCTION radar_brand_key(name text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT coalesce(nullif(regexp_replace(lower(name), '[\s_./()&-]+', '', 'g'), ''), lower(btrim(name)))
$$;

ALTER TABLE product_targets
    ADD COLUMN months bigint[],
    ADD COLUMN actuals bigint[] NOT NULL DEFAULT '{0,0,0,0,0,0,0,0,0,0,0,0}',
    ADD COLUMN tier smallint CHECK (tier BETWEEN 1 AND 3),
    ADD COLUMN fy_start text CHECK (fy_start ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    ADD COLUMN principal_ytd bigint CHECK (principal_ytd >= 0),
    ADD COLUMN previous_actual bigint CHECK (previous_actual >= 0),
    ADD COLUMN aliases text[] NOT NULL DEFAULT '{}';

-- Cumulative rounding keeps each quarter total exact.
UPDATE product_targets SET months = ARRAY(
    SELECT amount * k / 3 - amount * (k - 1) / 3
    FROM unnest(ARRAY[q1, q2, q3, q4]) WITH ORDINALITY AS quarter(amount, n), generate_series(1, 3) AS k
    ORDER BY n, k
);

ALTER TABLE product_targets
    ALTER COLUMN months SET NOT NULL,
    ADD CONSTRAINT product_targets_months_check
        CHECK (cardinality(months) = 12 AND array_position(months, NULL) IS NULL AND 0 <= ALL (months)),
    ADD CONSTRAINT product_targets_actuals_check
        CHECK (cardinality(actuals) = 12 AND array_position(actuals, NULL) IS NULL AND 0 <= ALL (actuals)),
    DROP COLUMN q1, DROP COLUMN q2, DROP COLUMN q3, DROP COLUMN q4;
ALTER TABLE product_targets
    ADD COLUMN q1 bigint NOT NULL GENERATED ALWAYS AS (months[1] + months[2] + months[3]) STORED,
    ADD COLUMN q2 bigint NOT NULL GENERATED ALWAYS AS (months[4] + months[5] + months[6]) STORED,
    ADD COLUMN q3 bigint NOT NULL GENERATED ALWAYS AS (months[7] + months[8] + months[9]) STORED,
    ADD COLUMN q4 bigint NOT NULL GENERATED ALWAYS AS (months[10] + months[11] + months[12]) STORED;

-- Planning rate per target year. Without a row IDR and USD are never combined.
CREATE TABLE target_rates (
    year bigint PRIMARY KEY,
    usd_idr bigint NOT NULL CHECK (usd_idr BETWEEN 1000 AND 1000000),
    updated_at bigint NOT NULL,
    updated_by text REFERENCES personnel(id)
);

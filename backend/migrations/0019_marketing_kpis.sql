-- Marketing: a division without deals. Its Hoshin Plan counts work (posts, leads, events) per person
-- instead of money per brand, so it does not fit product_targets.
ALTER TABLE tenants ADD CONSTRAINT tenants_division_check CHECK (division IN ('tps', 'ps', 'marketing'));

-- One row per KPI of the plan. Array positions are January..December.
CREATE TABLE kpi_items (
    id text PRIMARY KEY,
    tenant_id text NOT NULL REFERENCES tenants(id),
    year bigint NOT NULL CHECK (year BETWEEN 2020 AND 2100),
    code text NOT NULL,
    -- The KPI or objective this one supports. The objective itself is often not a row of the plan.
    parent_code text,
    position int NOT NULL,
    category text NOT NULL,
    objective text NOT NULL DEFAULT '',
    goal text NOT NULL DEFAULT '',
    title text NOT NULL,
    measurement text NOT NULL DEFAULT '',
    unit text NOT NULL DEFAULT '',
    -- The name in the file. The account is linked separately, because it may not exist yet.
    pic_name text NOT NULL,
    pic_id text REFERENCES personnel(id) ON DELETE SET NULL,
    -- Not whole numbers: a yearly target spread over the months can end in .5.
    months numeric[] NOT NULL
        CHECK (cardinality(months) = 12 AND array_position(months, NULL) IS NULL AND 0 <= ALL (months)),
    updated_at bigint NOT NULL,
    updated_by text REFERENCES personnel(id),
    UNIQUE (tenant_id, year, code)
);
CREATE INDEX kpi_items_pic_idx ON kpi_items (pic_id) WHERE pic_id IS NOT NULL;

-- What was achieved in a month. Without a row the month has not been reported, which differs from 0.
CREATE TABLE kpi_results (
    kpi_id text NOT NULL REFERENCES kpi_items(id) ON DELETE CASCADE,
    month smallint NOT NULL CHECK (month BETWEEN 1 AND 12),
    value numeric NOT NULL CHECK (value >= 0),
    note text NOT NULL DEFAULT '',
    evidence text[] NOT NULL DEFAULT '{}',
    updated_at bigint NOT NULL,
    updated_by text REFERENCES personnel(id),
    PRIMARY KEY (kpi_id, month)
);

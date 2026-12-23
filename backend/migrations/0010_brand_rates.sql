-- Optional rate per brand and year. Empty follows target_rates of that year, which stays the switch:
-- without a yearly rate, IDR and USD are never combined.
ALTER TABLE product_targets
    ADD COLUMN usd_idr_rate bigint CHECK (usd_idr_rate BETWEEN 1000 AND 1000000);

-- Last day of the customer's licence (YYYY-MM-DD). Feeds the renewal list of Product Specialists.
ALTER TABLE projects ADD COLUMN license_end text;
CREATE INDEX projects_license_end_idx ON projects (license_end) WHERE license_end IS NOT NULL AND deleted_at IS NULL;

-- Every spelling of a brand as a comparable key, the brand itself first. Stored, because matching
-- products to targets by regular expression costs seconds on a full pipeline.
-- The schema is spelled out so a restored backup can compute the column with an empty search_path.
CREATE FUNCTION radar_brand_keys(name text, aliases text[]) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT public.radar_brand_key(name)
        || ARRAY(SELECT public.radar_brand_key(x) FROM unnest(aliases) WITH ORDINALITY AS a(x, i) ORDER BY i)
$$;
ALTER TABLE product_targets
    ADD COLUMN brand_keys text[] GENERATED ALWAYS AS (radar_brand_keys(product_name, aliases)) STORED;

-- One key for every spelling of a brand, so catalogue products of different teams can be compared
-- ("Acme ISG" and "ACME-ISG"). Aliases come from the newest target that lists the name.
CREATE FUNCTION radar_product_key(name text) RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT coalesce((
        SELECT t.brand_keys[1] FROM product_targets t
        WHERE own.key = ANY(t.brand_keys)
        ORDER BY t.brand_keys[1] = own.key DESC, t.year DESC, t.product_key
        LIMIT 1
    ), own.key)
    FROM (SELECT radar_brand_key(name) AS key) own
$$;

-- The target of a year that covers a brand name, by its own name first and then by alias.
CREATE FUNCTION radar_target_of(brand text, target_year bigint) RETURNS SETOF product_targets
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT t.* FROM (SELECT radar_brand_key(brand) AS key) own
    JOIN product_targets t ON own.key = ANY(t.brand_keys)
    WHERE t.year = target_year
    ORDER BY t.brand_keys[1] = own.key DESC, t.usd_idr_rate IS NULL, t.product_key, t.currency
    LIMIT 1
$$;

-- One row per product name of each deal: an even share of the deal value in both currencies, named
-- after the target of its brand. The planning rate is the brand's own, else that of the year. Without
-- a rate for the year only the deal's own currency is filled and the other is 0.
CREATE FUNCTION radar_deal_shares(deals text[], target_year bigint)
RETURNS TABLE (project_id text, product_id text, brand text, idr numeric, usd numeric)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH names AS MATERIALIZED (
        SELECT pp.project_id, r.name, min(r.id) AS product_id,
               count(*) OVER (PARTITION BY pp.project_id) AS parts
        FROM project_products pp JOIN products r ON r.id = pp.product_id
        WHERE pp.project_id = ANY(deals)
        GROUP BY pp.project_id, r.name
    ), brands AS MATERIALIZED (
        SELECT n.name, coalesce(t.product_name, n.name) AS brand,
               CASE WHEN y.usd_idr IS NOT NULL THEN coalesce(t.usd_idr_rate, y.usd_idr)::numeric END AS rate
        FROM (SELECT DISTINCT name FROM names) n
        LEFT JOIN target_rates y ON y.year = target_year
        LEFT JOIN LATERAL radar_target_of(n.name, target_year) t ON true
    )
    SELECT n.project_id, n.product_id, b.brand,
           CASE WHEN p.deal_currency = 'IDR' THEN part ELSE coalesce(part * b.rate, 0) END,
           CASE WHEN p.deal_currency = 'USD' THEN part ELSE coalesce(part / b.rate, 0) END
    FROM names n JOIN brands b ON b.name = n.name JOIN projects p ON p.id = n.project_id
    CROSS JOIN LATERAL (SELECT p.deal_value::numeric / n.parts AS part) share
$$;

-- Value of each deal in both currencies, following the same rule. A deal without products uses the
-- yearly rate.
CREATE FUNCTION radar_deal_money(deals text[], target_year bigint)
RETURNS TABLE (project_id text, idr numeric, usd numeric)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH converted AS MATERIALIZED (
        SELECT s.project_id, sum(s.idr) AS idr, sum(s.usd) AS usd
        FROM radar_deal_shares(deals, target_year) s GROUP BY s.project_id
    )
    SELECT p.id,
           CASE WHEN p.deal_currency = 'IDR' THEN p.deal_value
                ELSE coalesce(c.idr, p.deal_value::numeric * y.usd_idr, 0) END,
           CASE WHEN p.deal_currency = 'USD' THEN p.deal_value
                ELSE coalesce(c.usd, p.deal_value::numeric / y.usd_idr, 0) END
    FROM projects p
    LEFT JOIN converted c ON c.project_id = p.id
    LEFT JOIN target_rates y ON y.year = target_year
    WHERE p.id = ANY(deals)
$$;

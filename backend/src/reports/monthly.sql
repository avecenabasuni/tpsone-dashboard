-- Close Won per brand and month. $1 selected teams, $2 readable owners, $3 year.
-- Same rules as insights.sql: one row per deal, multi-product deals are split evenly.
WITH won AS (
    SELECT p.id, p.deal_value AS amount, p.deal_currency AS currency, substr(ps.date, 6, 2)::int AS month
    FROM projects p JOIN project_stages ps ON ps.project_id = p.id AND ps.stage = 'close_won'
    WHERE p.deleted_at IS NULL AND left(ps.date, 4) = $3::bigint::text AND EXISTS (
        SELECT 1 FROM project_divisions d
        WHERE d.project_id = p.id AND d.tenant_id = ANY($1) AND d.owner_id IN (SELECT radar_people($2))
    )
), names AS (
    SELECT DISTINCT pp.project_id, product.name
    FROM project_products pp JOIN products product ON product.id = pp.product_id
    JOIN won ON won.id = pp.project_id
), shares AS (
    SELECT coalesce(target.product_name, names.name) AS name, month, won.currency,
           amount::numeric / count(*) OVER (PARTITION BY names.project_id) AS amount
    FROM names JOIN won ON won.id = names.project_id
    LEFT JOIN LATERAL radar_target_of(names.name, $3) target ON true
), brands AS (
    SELECT radar_brand_key(name) AS key, min(name) AS name FROM shares GROUP BY 1
), monthly AS (
    SELECT key, brands.name, m,
           coalesce(round(sum(amount) FILTER (WHERE currency = 'IDR')), 0) AS idr,
           coalesce(round(sum(amount) FILTER (WHERE currency = 'USD')), 0) AS usd
    FROM brands CROSS JOIN generate_series(1, 12) AS m
    LEFT JOIN shares ON radar_brand_key(shares.name) = key AND month = m
    GROUP BY key, brands.name, m
), items AS (
    SELECT name, jsonb_agg(idr ORDER BY m) AS idr, jsonb_agg(usd ORDER BY m) AS usd
    FROM monthly GROUP BY key, name
)
SELECT jsonb_build_object('year', $3::bigint, 'items', coalesce(jsonb_agg(to_jsonb(items) ORDER BY name), '[]')) FROM items;

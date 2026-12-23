-- $1 year, $2 person whose brands to show, or NULL for every brand.
WITH period AS (
    -- A month counts once any brand has a DQ figure for it.
    SELECT max(m) AS month FROM product_targets t, generate_series(1, 12) AS m
    WHERE t.year = $1 AND t.actuals[m] > 0
), brands AS (
    SELECT t.product_name, t.currency,
           (SELECT sum(x) FROM unnest(t.months[1:p.month]) x) AS target,
           (SELECT sum(x) FROM unnest(t.actuals[1:p.month]) x) AS actual,
           CASE WHEN t.currency = 'IDR' THEN 1 / nullif(coalesce(t.usd_idr_rate, y.usd_idr), 0)::numeric ELSE 1 END AS to_usd
    FROM product_targets t CROSS JOIN period p LEFT JOIN target_rates y ON y.year = t.year
    WHERE t.year = $1 AND p.month IS NOT NULL
      AND ($2::text IS NULL OR EXISTS (
          SELECT FROM personnel_products h JOIN products r ON r.id = h.product_id
          WHERE h.personnel_id = $2 AND radar_brand_key(r.name) = ANY(t.brand_keys)))
), behind AS (
    -- Without a rate for the year, rupiah targets cannot be ranked against dollar ones.
    SELECT * FROM brands WHERE target > actual AND to_usd IS NOT NULL
    ORDER BY (target - actual) * to_usd DESC, product_name LIMIT 3
)
SELECT coalesce(jsonb_agg(jsonb_build_object(
    'brand', product_name, 'currency', currency, 'target', target, 'actual', actual,
    'month', (SELECT month FROM period)
) ORDER BY (target - actual) * to_usd DESC, product_name), '[]') FROM behind

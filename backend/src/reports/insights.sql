-- $1 selected tenants, $2 readable owners, $3 year, $4 quarter.
-- Use EXISTS so a deal visible through multiple teams is still counted once.
WITH visible AS (
    SELECT p.id, p.owner_id, p.deal_value AS amount, p.deal_currency AS currency,
           p.is_closed, p.funnel_status, p.deal_type, p.distributor,
           CASE WHEN left(ps.date, 4) = $3::bigint::text
                THEN (substr(ps.date, 6, 2)::int + 2) / 3 END AS closed_q,
           ps.stage AS outcome,
           CASE WHEN left(p.target_close_month, 4) = $3::bigint::text
                THEN (substr(p.target_close_month, 6, 2)::int + 2) / 3 END AS target_q
    FROM projects p
    LEFT JOIN project_stages ps ON ps.project_id = p.id AND ps.stage IN ('close_won', 'close_lost')
    WHERE p.deleted_at IS NULL AND EXISTS (
        SELECT 1 FROM project_divisions d
        WHERE d.project_id = p.id AND d.tenant_id = ANY($1) AND d.owner_id IN (SELECT radar_people($2))
    )
), open_deals AS (
    SELECT * FROM visible WHERE NOT is_closed
), targets AS (
    SELECT product_name, currency, q, (ARRAY[q1,q2,q3,q4])[q] AS amount
    FROM product_targets CROSS JOIN generate_series(1,4) AS q
    WHERE year = $3
), quarter_amounts AS (
    SELECT q, 'target' AS metric, currency, amount FROM targets
    UNION ALL
    SELECT closed_q, 'won', currency, amount FROM visible WHERE outcome = 'close_won'
    UNION ALL
    SELECT target_q, funnel_status, currency, amount FROM open_deals
), quarterly AS (
    SELECT q, metric, jsonb_build_object(
        'idr', coalesce(sum(amount) FILTER (WHERE currency = 'IDR'), 0),
        'usd', coalesce(sum(amount) FILTER (WHERE currency = 'USD'), 0)
    ) AS money
    FROM generate_series(1,4) AS q
    CROSS JOIN unnest(ARRAY['won','commit','in_funnel','above_funnel','target']) AS metric
    LEFT JOIN quarter_amounts USING (q, metric)
    GROUP BY q, metric
), quarters AS (
    SELECT q, jsonb_object_agg(metric, money) || jsonb_build_object('quarter', q) AS item
    FROM quarterly GROUP BY q
), funnel AS (
    SELECT status, ord, count(id) AS count, jsonb_build_object(
        'idr', coalesce(sum(amount) FILTER (WHERE currency = 'IDR'), 0),
        'usd', coalesce(sum(amount) FILTER (WHERE currency = 'USD'), 0)
    ) AS value
    FROM unnest(ARRAY['above_funnel','in_funnel','commit']) WITH ORDINALITY AS s(status, ord)
    LEFT JOIN open_deals ON funnel_status = status
    GROUP BY status, ord
), mix AS (
    SELECT type, ord, count(id) AS count
    FROM unnest(ARRAY['new','renewal','unset']) WITH ORDINALITY AS m(type, ord)
    LEFT JOIN open_deals ON coalesce(deal_type, 'unset') = type
    GROUP BY type, ord
), distributors AS (
    SELECT min(distributor) AS name, count(*) AS count, jsonb_build_object(
        'idr', coalesce(sum(amount) FILTER (WHERE currency = 'IDR'), 0),
        'usd', coalesce(sum(amount) FILTER (WHERE currency = 'USD'), 0)
    ) AS value
    FROM open_deals WHERE distributor <> ''
    GROUP BY lower(btrim(regexp_replace(distributor, '\s+', ' ', 'g')))
    ORDER BY count DESC, name LIMIT 6
), leaders AS (
    SELECT p.id, p.full_name, p.short_name,
           count(*) FILTER (WHERE outcome = 'close_won') AS won_count,
           count(*) FILTER (WHERE outcome = 'close_lost') AS lost_count,
           coalesce(sum(amount) FILTER (WHERE outcome = 'close_won' AND currency = 'IDR'), 0) AS idr,
           coalesce(sum(amount) FILTER (WHERE outcome = 'close_won' AND currency = 'USD'), 0) AS usd
    FROM visible v JOIN personnel p ON p.id = v.owner_id
    WHERE closed_q = $4::bigint
    GROUP BY p.id ORDER BY idr DESC, usd DESC, won_count DESC, p.id LIMIT 10
), names AS (
    SELECT DISTINCT pp.project_id, product.name
    FROM project_products pp JOIN products product ON product.id = pp.product_id
    JOIN visible v ON v.id = pp.project_id
    WHERE (v.closed_q = $4 AND outcome = 'close_won')
       OR (NOT v.is_closed AND target_q = $4 AND funnel_status <> 'above_funnel')
), shares AS (
    -- Split over distinct names first, then group by the normalized product key.
    SELECT name, currency, CASE WHEN outcome = 'close_won' THEN 'won' ELSE 'forecast' END AS metric,
           amount::numeric / count(*) OVER (PARTITION BY project_id) AS amount
    FROM names JOIN visible ON visible.id = names.project_id
    UNION ALL
    SELECT product_name, currency, 'target', amount FROM targets WHERE q = $4
), products AS (
    SELECT coalesce(min(name) FILTER (WHERE metric = 'target'), min(name)) AS name,
           coalesce(sum(amount) FILTER (WHERE metric = 'target' AND currency = 'IDR'), 0) AS target_idr,
           coalesce(sum(amount) FILTER (WHERE metric = 'target' AND currency = 'USD'), 0) AS target_usd,
           coalesce(round(sum(amount) FILTER (WHERE metric = 'won' AND currency = 'IDR')), 0) AS won_idr,
           coalesce(round(sum(amount) FILTER (WHERE metric = 'won' AND currency = 'USD')), 0) AS won_usd,
           coalesce(round(sum(amount) FILTER (WHERE metric = 'forecast' AND currency = 'IDR')), 0) AS forecast_idr,
           coalesce(round(sum(amount) FILTER (WHERE metric = 'forecast' AND currency = 'USD')), 0) AS forecast_usd
    FROM shares
    GROUP BY lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))
)
SELECT jsonb_build_object(
    'year', $3, 'quarter', $4,
    'quarters', (SELECT jsonb_agg(item ORDER BY q) FROM quarters),
    'funnel', (SELECT jsonb_agg(to_jsonb(f) - 'ord' ORDER BY ord) FROM funnel f),
    'deal_mix', (SELECT jsonb_agg(to_jsonb(m) - 'ord' ORDER BY ord) FROM mix m),
    'distributors', coalesce((SELECT jsonb_agg(d ORDER BY count DESC, name) FROM distributors d), '[]'),
    'leaderboard', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'personnel', jsonb_build_object('id', id, 'full_name', full_name, 'short_name', short_name),
        'won_count', won_count, 'lost_count', lost_count,
        'won', jsonb_build_object('idr', idr, 'usd', usd),
        'win_rate', won_count::float8 / (won_count + lost_count)
    ) ORDER BY idr DESC, usd DESC, won_count DESC, id) FROM leaders), '[]'),
    'products', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'name', name,
        'target', jsonb_build_object('idr', target_idr, 'usd', target_usd),
        'won', jsonb_build_object('idr', won_idr, 'usd', won_usd),
        'forecast', jsonb_build_object('idr', forecast_idr, 'usd', forecast_usd)
    ) ORDER BY target_idr + won_idr + forecast_idr DESC, name)
    FROM products WHERE target_idr + target_usd + won_idr + won_usd + forecast_idr + forecast_usd > 0), '[]')
);

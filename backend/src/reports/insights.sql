-- $1 selected tenants, $2 readable owners, $3 year, $4 quarter.
-- Use EXISTS so a deal visible through multiple teams is still counted once.
-- Every amount is an (idr, usd) pair: with a planning rate for the year both hold the full value,
-- without one only the original currency is filled.
WITH readable AS MATERIALIZED (
    SELECT p.* FROM projects p
    WHERE p.deleted_at IS NULL AND EXISTS (
        SELECT 1 FROM project_divisions d
        WHERE d.project_id = p.id AND d.tenant_id = ANY($1) AND d.owner_id IN (SELECT radar_people($2))
    )
), visible AS MATERIALIZED (
    SELECT p.id, p.owner_id, money.idr, money.usd,
           p.is_closed, p.funnel_status, p.deal_type, p.distributor,
           CASE WHEN left(ps.date, 4) = $3::bigint::text
                THEN (substr(ps.date, 6, 2)::int + 2) / 3 END AS closed_q,
           ps.stage AS outcome,
           CASE WHEN left(p.target_close_month, 4) = $3::bigint::text
                THEN (substr(p.target_close_month, 6, 2)::int + 2) / 3 END AS target_q
    FROM readable p
    LEFT JOIN project_stages ps ON ps.project_id = p.id AND ps.stage IN ('close_won', 'close_lost')
    JOIN radar_deal_money((SELECT array_agg(id) FROM readable), $3) money ON money.project_id = p.id
), open_deals AS (
    SELECT * FROM visible WHERE NOT is_closed
), targets AS (
    SELECT t.product_name, q,
           CASE WHEN currency = 'IDR' THEN amount ELSE coalesce(amount * rate, 0) END AS idr,
           CASE WHEN currency = 'USD' THEN amount ELSE coalesce(amount / rate, 0) END AS usd
    FROM product_targets t CROSS JOIN generate_series(1,4) AS q
    LEFT JOIN target_rates y ON y.year = t.year
    CROSS JOIN LATERAL (
        SELECT (ARRAY[q1,q2,q3,q4])[q]::numeric AS amount,
               CASE WHEN y.usd_idr IS NOT NULL THEN coalesce(t.usd_idr_rate, y.usd_idr)::numeric END AS rate
    ) own
    WHERE t.year = $3
), quarter_amounts AS (
    SELECT q, 'target' AS metric, idr, usd FROM targets
    UNION ALL
    SELECT closed_q, 'won', idr, usd FROM visible WHERE outcome = 'close_won'
    UNION ALL
    SELECT target_q, funnel_status, idr, usd FROM open_deals
), quarterly AS (
    SELECT q, metric, jsonb_build_object(
        'idr', coalesce(round(sum(idr)), 0),
        'usd', coalesce(round(sum(usd)), 0)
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
        'idr', coalesce(round(sum(idr)), 0),
        'usd', coalesce(round(sum(usd)), 0)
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
        'idr', coalesce(round(sum(idr)), 0),
        'usd', coalesce(round(sum(usd)), 0)
    ) AS value
    FROM open_deals WHERE distributor <> ''
    GROUP BY lower(btrim(regexp_replace(distributor, '\s+', ' ', 'g')))
    ORDER BY count DESC, name LIMIT 6
), leaders AS (
    SELECT p.id, p.full_name, p.short_name,
           count(*) FILTER (WHERE outcome = 'close_won') AS won_count,
           count(*) FILTER (WHERE outcome = 'close_lost') AS lost_count,
           coalesce(round(sum(v.idr) FILTER (WHERE outcome = 'close_won')), 0) AS idr,
           coalesce(round(sum(v.usd) FILTER (WHERE outcome = 'close_won')), 0) AS usd
    FROM visible v JOIN personnel p ON p.id = v.owner_id
    WHERE closed_q = $4::bigint
    GROUP BY p.id ORDER BY idr DESC, usd DESC, won_count DESC, p.id LIMIT 10
), shares AS (
    -- A deal is split evenly over its products; each share is named after the target of its brand.
    SELECT share.brand AS name, CASE WHEN outcome = 'close_won' THEN 'won' WHEN funnel_status = 'commit' THEN 'commit' ELSE 'forecast' END AS metric,
           share.idr, share.usd
    FROM visible v
    JOIN radar_deal_shares((SELECT array_agg(id) FROM visible), $3) share ON share.project_id = v.id
    WHERE (v.closed_q = $4 AND outcome = 'close_won')
       OR (NOT v.is_closed AND target_q = $4 AND funnel_status <> 'above_funnel')
    UNION ALL
    SELECT product_name, 'target', idr, usd FROM targets WHERE q = $4
), products AS (
    SELECT min(name) AS name,
           coalesce(round(sum(idr) FILTER (WHERE metric = 'target')), 0) AS target_idr,
           coalesce(round(sum(usd) FILTER (WHERE metric = 'target')), 0) AS target_usd,
           coalesce(round(sum(idr) FILTER (WHERE metric = 'won')), 0) AS won_idr,
           coalesce(round(sum(usd) FILTER (WHERE metric = 'won')), 0) AS won_usd,
           coalesce(round(sum(idr) FILTER (WHERE metric = 'commit')), 0) AS commit_idr,
           coalesce(round(sum(usd) FILTER (WHERE metric = 'commit')), 0) AS commit_usd,
           coalesce(round(sum(idr) FILTER (WHERE metric IN ('forecast','commit'))), 0) AS forecast_idr,
           coalesce(round(sum(usd) FILTER (WHERE metric IN ('forecast','commit'))), 0) AS forecast_usd
    FROM shares
    GROUP BY radar_brand_key(name)
)
SELECT jsonb_build_object(
    'year', $3, 'quarter', $4,
    'usd_idr_rate', (SELECT usd_idr FROM target_rates WHERE year = $3),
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
        'commit', jsonb_build_object('idr', commit_idr, 'usd', commit_usd),
        'forecast', jsonb_build_object('idr', forecast_idr, 'usd', forecast_usd)
    ) ORDER BY target_idr + won_idr + forecast_idr DESC, name)
    FROM products WHERE target_idr + target_usd + won_idr + won_usd + forecast_idr + forecast_usd > 0), '[]')
);

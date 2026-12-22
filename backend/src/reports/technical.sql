-- TPS dashboard. $1 selected teams, $2 readable owners (one owner when filtered), $3 year, $4 quarter.
WITH period AS (
    SELECT today, today::text AS today_text, (today + 90)::text AS in_90,
           (today - interval '12 months')::date::text AS year_ago,
           (today - stale)::text AS stale_before, (today - warn)::text AS long_before,
           start::text AS q_from, (start + interval '3 months')::date::text AS q_to,
           (start - interval '3 months')::date::text AS prev_from,
           date_trunc('quarter', today)::date::text AS this_quarter
    FROM (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today,
                 make_date($3::int, $4::int * 3 - 2, 1) AS start,
                 coalesce((SELECT value_json::int FROM app_settings WHERE key = 'stale_days'), 14) AS stale,
                 coalesce((SELECT value_json::int FROM app_settings WHERE key = 'poc_warn_days'), 30) AS warn) d
), links AS MATERIALIZED (
    -- One row per matching division, so every owner of a shared deal gets credit.
    SELECT d.project_id, d.tenant_id, d.owner_id
    FROM project_divisions d
    WHERE d.tenant_id = ANY($1) AND d.owner_id IN (SELECT radar_people($2))
), visible AS MATERIALIZED (
    SELECT p.id, p.tenant_id AS origin, p.customer_id, p.current_stage, NOT p.is_closed AS open,
           p.dropped_on, nullif(p.poc_start, '') AS poc_start, nullif(p.poc_end, '') AS poc_end,
           nullif(p.poc_result, '') AS poc_result,
           (to_timestamp(p.created_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date::text AS created_on
    FROM projects p
    WHERE p.deleted_at IS NULL AND p.id IN (SELECT project_id FROM links)
), events AS MATERIALIZED (
    SELECT s.project_id, s.stage, s.date, lead(s.date) OVER (
        PARTITION BY s.project_id
        ORDER BY s.date, array_position(ARRAY['presentation', 'demo_solution', 'sizing', 'assessment',
                                              'poc', 'tech_proposal', 'close_won', 'close_lost'], s.stage)
    ) AS next_date
    FROM project_stages s JOIN visible v ON v.id = s.project_id
), history AS (
    SELECT project_id, max(date) AS last_date,
           max(date) FILTER (WHERE stage = 'poc') AS poc_on,
           max(next_date) FILTER (WHERE stage = 'poc') AS poc_left_on,
           max(date) FILTER (WHERE stage IN ('close_won', 'close_lost')) AS closed_on
    FROM events GROUP BY project_id
), deals AS MATERIALIZED (
    SELECT v.*, coalesce(h.last_date, v.created_on) AS last_update,
           coalesce(h.closed_on, v.dropped_on) AS closed_on,
           coalesce(v.poc_start, h.poc_on) AS started_on,
           coalesce(v.poc_end, h.poc_left_on) AS ended_on,
           coalesce(v.open AND v.current_stage = 'poc', false) AS running
    FROM visible v LEFT JOIN history h ON h.project_id = v.id
), pocs AS MATERIALIZED (
    SELECT d.id, d.origin, d.customer_id, d.started_on, d.poc_end, d.running,
           CASE
               WHEN running AND poc_result IS NULL AND poc_end < today_text THEN 'overdue'
               WHEN running AND poc_start < long_before THEN 'long'
               -- Old closed deals would pile up forever, so only those closed this quarter show.
               -- projects/filter.sql has the same rule for the Funnel link.
               WHEN poc_result IS NULL AND poc_start IS NOT NULL
                    AND (poc_end < today_text OR NOT open OR current_stage = 'tech_proposal')
                    AND (open OR closed_on >= this_quarter) THEN 'unresolved'
               WHEN running THEN 'running'
           END AS state
    FROM deals d CROSS JOIN period
), finished AS (
    SELECT CASE WHEN ended_on >= q_from THEN 'now' ELSE 'previous' END AS span, poc_result,
           CASE WHEN ended_on >= poc_start THEN ended_on::date - poc_start::date END AS days
    FROM deals CROSS JOIN period
    WHERE poc_result IS NOT NULL AND ended_on >= prev_from AND ended_on < q_to
), poc_totals AS (
    SELECT count(*) FILTER (WHERE span = 'now' AND poc_result = 'success') AS success,
           count(*) FILTER (WHERE span = 'now' AND poc_result = 'failed') AS failed,
           count(*) FILTER (WHERE span = 'previous' AND poc_result = 'success') AS success_previous,
           count(*) FILTER (WHERE span = 'previous' AND poc_result = 'failed') AS failed_previous,
           round(avg(days) FILTER (WHERE span = 'now'), 1) AS days,
           round(avg(days) FILTER (WHERE span = 'previous'), 1) AS days_previous
    FROM finished
), closings AS (
    SELECT count(*) FILTER (WHERE stage = 'close_won' AND date >= q_from) AS won,
           count(*) FILTER (WHERE stage = 'close_lost' AND date >= q_from) AS lost,
           count(*) FILTER (WHERE stage = 'close_won' AND date < q_from) AS won_previous,
           count(*) FILTER (WHERE stage = 'close_lost' AND date < q_from) AS lost_previous
    FROM events CROSS JOIN period
    WHERE date >= prev_from AND date < q_to
), acts AS MATERIALIZED (
    SELECT a.personnel_id, a.type, a.date >= q_from AS in_quarter
    FROM activities a CROSS JOIN period
    WHERE a.tenant_id = ANY($1) AND a.personnel_id IN (SELECT radar_people($2))
      AND a.date >= prev_from AND a.date < q_to
), holders AS (
    SELECT p.id, p.short_name FROM personnel p
    WHERE p.active AND p.id IN (SELECT radar_people($2)) AND EXISTS (
        SELECT FROM tenant_members m WHERE m.personnel_id = p.id AND m.active AND m.tenant_id = ANY($1))
), certs AS MATERIALIZED (
    SELECT c.id, c.name, c.issuer, c.product_id, c.expiry, c.personnel_id, h.short_name,
           CASE WHEN c.expiry < today_text THEN 'expired'
                WHEN c.expiry <= in_90 THEN 'expiring' ELSE 'valid' END AS state
    FROM certifications c JOIN holders h ON h.id = c.personnel_id CROSS JOIN period
    WHERE c.kind = 'certification' AND c.status = 'pass'
), open_products AS (
    SELECT d.id AS project_id, pp.product_id
    FROM deals d JOIN project_products pp ON pp.project_id = d.id
    WHERE d.open
), product_keys AS MATERIALIZED (
    -- The brand lookup reads the targets, so run it once per product and not once per deal.
    SELECT id, name, radar_product_key(name) AS key FROM products
    WHERE id IN (SELECT product_id FROM open_products UNION SELECT product_id FROM certs)
), demand AS (
    SELECT k.key, count(DISTINCT o.project_id) AS open
    FROM open_products o JOIN product_keys k ON k.id = o.product_id
    GROUP BY k.key
), supply AS (
    SELECT k.key, count(DISTINCT c.personnel_id) FILTER (WHERE c.state <> 'expired') AS holders,
           count(DISTINCT c.personnel_id) FILTER (WHERE c.state = 'expiring') AS expiring
    FROM certs c JOIN product_keys k ON k.id = c.product_id
    GROUP BY k.key
), brands AS (
    SELECT n.name, coalesce(s.holders, 0) AS holders, coalesce(s.expiring, 0) AS expiring,
           coalesce(d.open, 0) AS open
    FROM (SELECT key, min(name) AS name FROM product_keys GROUP BY key) n
    LEFT JOIN supply s ON s.key = n.key
    LEFT JOIN demand d ON d.key = n.key
    WHERE coalesce(s.holders, 0) + coalesce(d.open, 0) > 0
    ORDER BY coalesce(d.open, 0) - coalesce(s.holders, 0) DESC, open DESC, n.name
    LIMIT 12
), stages AS (
    SELECT l.stage, l.ord,
           (SELECT count(*) FROM deals d WHERE d.open AND d.current_stage = l.stage) AS count,
           (SELECT round(avg(e.next_date::date - e.date::date), 1) FROM events e, period
            WHERE e.stage = l.stage AND e.next_date >= year_ago) AS avg_days
    FROM unnest(ARRAY['presentation', 'demo_solution', 'sizing', 'assessment', 'poc', 'tech_proposal'])
         WITH ORDINALITY AS l(stage, ord)
), poc_picks AS (
    -- Cut to the listed rows before building cards: the lookups below run per row.
    SELECT *, state <> 'running' AS attention FROM pocs
    WHERE state IS NOT NULL AND started_on IS NOT NULL
    ORDER BY attention DESC, started_on, id
    LIMIT 8
), poc_cards AS (
    SELECT p.attention, p.started_on, p.id, jsonb_build_object(
        'id', p.id, 'customer', c.name, 'owner', o.short_name,
        'products', coalesce((SELECT jsonb_agg(DISTINCT r.name) FROM project_products pp
                              JOIN products r ON r.id = pp.product_id WHERE pp.project_id = p.id), '[]'),
        'start', p.started_on, 'end', p.poc_end,
        'days', greatest(today - p.started_on::date, 0), 'state', p.state) AS card
    FROM poc_picks p CROSS JOIN period JOIN customers c ON c.id = p.customer_id
    CROSS JOIN LATERAL (
        -- The originating team names the deal when it is among the selected ones.
        SELECT n.short_name FROM links l JOIN personnel n ON n.id = l.owner_id
        WHERE l.project_id = p.id ORDER BY (l.tenant_id = p.origin) DESC, l.tenant_id LIMIT 1
    ) o
), work AS (
    -- One person with two teams on a deal counts it once.
    SELECT l.owner_id AS id,
           count(DISTINCT d.id) FILTER (WHERE d.open) AS open,
           count(DISTINCT d.id) FILTER (WHERE d.running) AS poc_running,
           count(DISTINCT d.id) FILTER (WHERE d.open AND d.last_update < stale_before) AS needs_update,
           0::bigint AS activities, 0::bigint AS certs_expiring
    FROM links l JOIN deals d ON d.id = l.project_id CROSS JOIN period
    GROUP BY l.owner_id
    UNION ALL
    SELECT personnel_id, 0, 0, 0, count(*), 0 FROM acts WHERE in_quarter GROUP BY personnel_id
    UNION ALL
    SELECT personnel_id, 0, 0, 0, 0, count(*) FROM certs WHERE state = 'expiring' GROUP BY personnel_id
), people AS (
    SELECT p.id, p.full_name, p.short_name, sum(w.open) AS open, sum(w.poc_running) AS poc_running,
           sum(w.needs_update) AS needs_update, sum(w.activities) AS activities,
           sum(w.certs_expiring) AS certs_expiring
    FROM work w JOIN personnel p ON p.id = w.id
    GROUP BY p.id
    HAVING sum(w.open + w.activities + w.certs_expiring) > 0
)
SELECT jsonb_build_object(
    'year', $3::bigint, 'quarter', $4::bigint,
    'kpi', (SELECT jsonb_build_object(
        'open', (SELECT count(*) FROM deals WHERE open),
        'needs_update', (SELECT count(*) FROM deals CROSS JOIN period WHERE open AND last_update < stale_before),
        'poc_running', (SELECT count(*) FROM pocs WHERE running),
        'poc_attention', (SELECT count(*) FROM pocs WHERE state <> 'running'),
        'poc_success', t.success, 'poc_failed', t.failed,
        'poc_success_previous', t.success_previous, 'poc_failed_previous', t.failed_previous,
        'poc_days', t.days, 'poc_days_previous', t.days_previous,
        'won', c.won, 'lost', c.lost, 'won_previous', c.won_previous, 'lost_previous', c.lost_previous,
        'activities', (SELECT count(*) FROM acts WHERE in_quarter),
        'activities_previous', (SELECT count(*) FROM acts WHERE NOT in_quarter),
        'certs_expiring', (SELECT count(*) FROM certs WHERE state = 'expiring')
    ) FROM poc_totals t CROSS JOIN closings c),
    'pocs', coalesce((SELECT jsonb_agg(card ORDER BY attention DESC, started_on, id) FROM poc_cards), '[]'),
    'stages', (SELECT jsonb_agg(jsonb_build_object('stage', stage, 'count', count, 'avg_days', avg_days)
                                ORDER BY ord) FROM stages),
    'activity_types', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY count DESC, name)
        FROM (SELECT coalesce(k.name, type) AS name, count(*) AS count
              FROM acts LEFT JOIN activity_types k ON k.id = acts.type WHERE in_quarter
              GROUP BY coalesce(k.name, type) ORDER BY count DESC, name LIMIT 8) t), '[]'),
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'personnel', jsonb_build_object('id', id, 'full_name', full_name, 'short_name', short_name),
        'open', open, 'poc_running', poc_running, 'needs_update', needs_update,
        'activities', activities, 'certs_expiring', certs_expiring
    ) ORDER BY open DESC, activities DESC, lower(short_name), id) FROM people), '[]'),
    'certifications', jsonb_build_object(
        'valid', (SELECT count(*) FROM certs WHERE state = 'valid'),
        'expiring', (SELECT count(*) FROM certs WHERE state = 'expiring'),
        'expired', (SELECT count(*) FROM certs WHERE state = 'expired'),
        'expiring_items', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'id', id, 'name', name, 'issuer', issuer, 'person', short_name, 'expiry', expiry
        ) ORDER BY expiry, id) FROM certs WHERE state = 'expiring'), '[]'),
        'brands', coalesce((SELECT jsonb_agg(to_jsonb(b) ORDER BY open - holders DESC, open DESC, name)
                            FROM brands b), '[]')
    )
);

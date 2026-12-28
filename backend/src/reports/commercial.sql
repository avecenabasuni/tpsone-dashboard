-- PS dashboard. $1 selected teams, $2 readable owners (one owner when filtered), $3 year, $4 quarter.
WITH period AS (
    SELECT today::text AS today, to_char(today, 'YYYY-MM') AS this_month,
           (today - 90)::text AS past_from, (today + 30)::text AS in_30,
           (today + 60)::text AS in_60, (today + 90)::text AS in_90,
           start::text AS q_from, (start + interval '3 months')::date::text AS q_to,
           (start - interval '3 months')::date::text AS prev_from,
           to_char(start, 'YYYY-MM') AS month_from,
           to_char(start + interval '3 months', 'YYYY-MM') AS month_to
    FROM (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today,
                 make_date($3::int, $4::int * 3 - 2, 1) AS start) d
), links AS MATERIALIZED (
    -- One row per matching division, so every owner of a shared deal gets credit.
    SELECT d.project_id, d.tenant_id, d.owner_id, t.division
    FROM project_divisions d JOIN tenants t ON t.id = d.tenant_id
    WHERE d.tenant_id = ANY($1) AND d.owner_id IN (SELECT radar_people($2))
), deals AS (
    SELECT p.id, p.created_at, p.tenant_id AS origin, p.customer_id, p.funnel_status, p.deal_type, p.deal_value,
           p.license_end, NOT p.is_closed AS open, nullif(p.target_close_month, '') AS target_month,
           nullif(btrim(p.deal_reg), '') AS deal_reg, nullif(btrim(p.distributor), '') AS distributor,
           won.date AS won_on
    FROM projects p
    LEFT JOIN project_stages won ON won.project_id = p.id AND won.stage = 'close_won'
    WHERE p.deleted_at IS NULL AND p.id IN (SELECT project_id FROM links)
), windows AS (
    SELECT (extract(epoch FROM (prev_from::timestamp AT TIME ZONE 'Asia/Jakarta')) * 1000)::bigint AS first_ms,
           (extract(epoch FROM (q_from::timestamp AT TIME ZONE 'Asia/Jakarta')) * 1000)::bigint AS current_ms,
           (extract(epoch FROM (q_to::timestamp AT TIME ZONE 'Asia/Jakarta')) * 1000)::bigint AS end_ms
    FROM period
), edits AS MATERIALIZED (
    -- Use the same visible, distinct projects as the dashboard, including shared deals only once.
    SELECT d.id, a.at, a.changes_json::jsonb AS change
    FROM deals d JOIN audit_log a ON a.entity = 'project' AND a.entity_id = d.id
    CROSS JOIN windows
    WHERE a.action = 'update' AND a.at >= first_ms AND a.at < end_ms
), movements AS (
    SELECT id, created_at >= current_ms AS selected, 'created' AS kind
    FROM deals CROSS JOIN windows WHERE created_at >= first_ms AND created_at < end_ms
    UNION ALL
    SELECT id, at >= current_ms, kind
    FROM edits CROSS JOIN windows
    CROSS JOIN LATERAL (VALUES
        (CASE WHEN jsonb_typeof(change#>'{before,deal_value}') = 'number'
               AND jsonb_typeof(change#>'{after,deal_value}') = 'number'
               AND change#>>'{before,deal_currency}' IS NOT DISTINCT FROM change#>>'{after,deal_currency}'
              THEN CASE WHEN change#>'{before,deal_value}' < change#>'{after,deal_value}' THEN 'increased'
                        WHEN change#>'{before,deal_value}' > change#>'{after,deal_value}' THEN 'decreased' END END),
        (CASE WHEN nullif(change#>>'{before,target_close_month}', '') IS NOT NULL
               AND nullif(change#>>'{after,target_close_month}', '') IS NOT NULL
               AND change#>>'{before,target_close_month}' <> change#>>'{after,target_close_month}' THEN 'shifted' END)
    ) changes(kind)
    WHERE kind IS NOT NULL AND change->>'applied' IS DISTINCT FROM 'false'
), counts AS (
    SELECT k, jsonb_build_array(count(DISTINCT id) FILTER (WHERE selected),
                                count(DISTINCT id) FILTER (WHERE NOT selected)) AS totals
    FROM (VALUES ('created'), ('increased'), ('decreased'), ('shifted')) keys(k)
    LEFT JOIN movements ON kind = k GROUP BY k
), flagged AS MATERIALIZED (
    SELECT d.*,
           coalesce(open AND target_month >= month_from AND target_month < month_to, false) AS closing,
           coalesce(open AND target_month < this_month, false) AS overdue,
           open AND funnel_status IN ('commit', 'in_funnel') AND deal_reg IS NULL AS unregistered,
           coalesce(won_on >= q_from AND won_on < q_to, false) AS won,
           coalesce(won_on >= prev_from AND won_on < q_from, false) AS won_previous,
           -- A won deal still renews, so only lost and dropped licences are left out.
           CASE WHEN funnel_status IN ('lost', 'dropped') OR license_end < past_from OR license_end > in_90 THEN NULL
                WHEN license_end < today THEN 'past'
                WHEN license_end <= in_30 THEN '30'
                WHEN license_end <= in_60 THEN '60'
                WHEN license_end IS NOT NULL THEN '90' END AS bucket
    FROM deals d CROSS JOIN period
), valued AS MATERIALIZED (
    -- One set-based conversion, and only for deals that show up somewhere.
    SELECT f.*, money.idr, money.usd
    FROM flagged f JOIN radar_deal_money(
        (SELECT array_agg(id) FROM flagged WHERE open OR won OR won_previous OR bucket IS NOT NULL), $3
    ) money ON money.project_id = f.id
), hits AS MATERIALIZED (
    SELECT v.id, t.section, t.key, v.idr, v.usd
    FROM valued v CROSS JOIN LATERAL (VALUES
        ('kpi', 'open', open),
        ('kpi', 'commit', open AND funnel_status = 'commit'),
        ('kpi', 'closing', closing),
        ('kpi', 'overdue', overdue),
        ('kpi', 'won', won),
        ('kpi', 'won_previous', won_previous),
        ('kpi', 'renewal', coalesce(open AND deal_type = 'renewal', false)),
        ('kpi', 'unregistered', unregistered),
        ('status', funnel_status, open),
        ('mix', coalesce(deal_type, 'unset'), open),
        ('renewals', bucket, bucket IS NOT NULL)
    ) AS t(section, key, hit)
    WHERE t.hit
), labels(section, key, ord) AS (
    VALUES ('kpi', 'open', 1), ('kpi', 'commit', 2), ('kpi', 'closing', 3), ('kpi', 'overdue', 4),
           ('kpi', 'won', 5), ('kpi', 'won_previous', 6), ('kpi', 'renewal', 7),
           ('kpi', 'unregistered', 8),
           ('status', 'above_funnel', 1), ('status', 'in_funnel', 2), ('status', 'commit', 3),
           ('mix', 'new', 1), ('mix', 'renewal', 2), ('mix', 'unset', 3),
           ('renewals', 'past', 1), ('renewals', '30', 2), ('renewals', '60', 3), ('renewals', '90', 4)
), sections AS (
    SELECT section, key, ord, count(h.id) AS count, jsonb_build_object(
        'idr', coalesce(round(sum(h.idr)), 0), 'usd', coalesce(round(sum(h.usd)), 0)) AS value
    FROM labels LEFT JOIN hits h USING (section, key)
    GROUP BY section, key, ord
), credits AS (
    -- DISTINCT: one person or division counts a deal once, even with two matching teams.
    SELECT DISTINCT 'person' AS kind, owner_id AS key, project_id FROM links
    UNION ALL
    SELECT DISTINCT 'division', division, project_id FROM links
), credit_metrics AS (
    SELECT c.kind, c.key, m.metric, count(h.id) AS count, jsonb_build_object(
        'idr', coalesce(round(sum(h.idr)), 0), 'usd', coalesce(round(sum(h.usd)), 0)) AS value
    FROM credits c
    CROSS JOIN unnest(ARRAY['open', 'commit', 'won', 'overdue']) AS m(metric)
    LEFT JOIN hits h ON h.id = c.project_id AND h.section = 'kpi' AND h.key = m.metric
    GROUP BY c.kind, c.key, m.metric
), credited AS (
    SELECT kind, key, jsonb_object_agg(metric, jsonb_build_object('count', count, 'value', value)) AS m
    FROM credit_metrics GROUP BY kind, key
), people AS (
    SELECT p.id, p.short_name, c.m, jsonb_build_object(
        'personnel', jsonb_build_object('id', p.id, 'full_name', p.full_name, 'short_name', p.short_name),
        'open', c.m->'open', 'commit', c.m->'commit', 'won', c.m->'won',
        'overdue', c.m->'overdue'->'count') AS item
    FROM credited c JOIN personnel p ON p.id = c.key
    WHERE c.kind = 'person' AND ((c.m->'open'->>'count')::bigint > 0 OR (c.m->'won'->>'count')::bigint > 0)
), divisions AS (
    -- Every division of the selected teams is listed, also without deals.
    SELECT s.division, jsonb_build_object('division', s.division,
        'open', coalesce(c.m->'open', zero), 'commit', coalesce(c.m->'commit', zero),
        'won', coalesce(c.m->'won', zero)) AS item
    FROM (SELECT DISTINCT division FROM tenants WHERE id = ANY($1)) s
    LEFT JOIN credited c ON c.kind = 'division' AND c.key = s.division
    CROSS JOIN (SELECT '{"count":0,"value":{"idr":0,"usd":0}}'::jsonb AS zero) z
), distributors AS (
    SELECT min(distributor) AS name, count(*) AS count,
           coalesce(round(sum(idr)), 0) AS idr, coalesce(round(sum(usd)), 0) AS usd
    FROM valued WHERE open AND distributor IS NOT NULL
    GROUP BY lower(btrim(regexp_replace(distributor, '\s+', ' ', 'g')))
    ORDER BY idr DESC, usd DESC, count DESC, name LIMIT 8
), picks AS (
    (SELECT 'closing' AS list, id, row_number() OVER (ORDER BY target_month, idr DESC, usd DESC, id) AS n
     FROM valued WHERE closing ORDER BY n LIMIT 8)
    UNION ALL
    (SELECT 'overdue', id, row_number() OVER (ORDER BY target_month, idr DESC, usd DESC, id) AS n
     FROM valued WHERE overdue ORDER BY n LIMIT 8)
    UNION ALL
    (SELECT 'renewal', id, row_number() OVER (ORDER BY license_end, idr DESC, usd DESC, id) AS n
     FROM valued WHERE bucket IS NOT NULL ORDER BY n LIMIT 8)
    UNION ALL
    (SELECT 'unregistered', id, row_number() OVER (ORDER BY idr DESC, usd DESC, id) AS n
     FROM valued WHERE unregistered ORDER BY n LIMIT 8)
    UNION ALL
    (SELECT 'top', id, row_number() OVER (ORDER BY idr DESC, usd DESC, id) AS n
     FROM valued WHERE open ORDER BY n LIMIT 8)
), cards AS (
    SELECT k.list, k.n, jsonb_build_object(
        'id', v.id, 'customer', c.name, 'owner', o.short_name, 'pics', o.pics,
        'products', coalesce((SELECT jsonb_agg(DISTINCT r.name) FROM project_products pp
                              JOIN products r ON r.id = pp.product_id WHERE pp.project_id = v.id), '[]'),
        'funnel_status', v.funnel_status, 'target_close_month', v.target_month,
        'license_end', v.license_end, 'deal_reg', v.deal_reg,
        'value', jsonb_build_object('idr', round(v.idr), 'usd', round(v.usd))) AS card
    FROM picks k JOIN valued v USING (id) JOIN customers c ON c.id = v.customer_id
    CROSS JOIN LATERAL (
        -- The originating team names the deal when it is among the selected ones.
        SELECT (array_agg(p.short_name ORDER BY (l.tenant_id = v.origin) DESC, l.tenant_id))[1] AS short_name,
               jsonb_agg(jsonb_build_object('division', l.division, 'name', p.short_name)
                         ORDER BY l.division DESC, l.tenant_id) AS pics
        FROM links l JOIN personnel p ON p.id = l.owner_id
        WHERE l.project_id = v.id
    ) o
), lists AS (
    SELECT list, jsonb_agg(card ORDER BY n) AS items FROM cards GROUP BY list
), quality AS (
    SELECT jsonb_build_object(
        'open', count(*),
        'no_value', count(*) FILTER (WHERE deal_value = 0),
        'no_target_close', count(*) FILTER (WHERE target_month IS NULL),
        'no_deal_type', count(*) FILTER (WHERE deal_type IS NULL),
        'no_distributor', count(*) FILTER (WHERE distributor IS NULL),
        'no_deal_reg', count(*) FILTER (WHERE deal_reg IS NULL)) AS item
    FROM valued WHERE open
)
SELECT jsonb_build_object(
    'year', $3::bigint, 'quarter', $4::bigint,
    'movements', (SELECT jsonb_object_agg(k, totals) FROM counts),
    'usd_idr_rate', (SELECT usd_idr FROM target_rates WHERE year = $3),
    'kpi', (SELECT jsonb_object_agg(key, jsonb_build_object('count', count, 'value', value))
            FROM sections WHERE section = 'kpi'),
    'status', (SELECT jsonb_agg(jsonb_build_object('status', key, 'count', count, 'value', value) ORDER BY ord)
               FROM sections WHERE section = 'status'),
    'mix', (SELECT jsonb_agg(jsonb_build_object('type', key, 'count', count, 'value', value) ORDER BY ord)
            FROM sections WHERE section = 'mix'),
    'distributors', coalesce((SELECT jsonb_agg(jsonb_build_object('name', name, 'count', count,
        'value', jsonb_build_object('idr', idr, 'usd', usd)) ORDER BY idr DESC, usd DESC, count DESC, name)
        FROM distributors), '[]'),
    'renewals', (SELECT jsonb_agg(jsonb_build_object('bucket', key, 'count', count, 'value', value) ORDER BY ord)
                 FROM sections WHERE section = 'renewals'),
    'closing_deals', coalesce((SELECT items FROM lists WHERE list = 'closing'), '[]'),
    'overdue_deals', coalesce((SELECT items FROM lists WHERE list = 'overdue'), '[]'),
    'renewal_deals', coalesce((SELECT items FROM lists WHERE list = 'renewal'), '[]'),
    'unregistered_deals', coalesce((SELECT items FROM lists WHERE list = 'unregistered'), '[]'),
    'top_deals', coalesce((SELECT items FROM lists WHERE list = 'top'), '[]'),
    'people', coalesce((SELECT jsonb_agg(item ORDER BY
        (m->'won'->'value'->>'idr')::numeric DESC, (m->'won'->'value'->>'usd')::numeric DESC,
        (m->'open'->'value'->>'idr')::numeric DESC, (m->'open'->'value'->>'usd')::numeric DESC,
        lower(short_name), id) FROM people), '[]'),
    'divisions', coalesce((SELECT jsonb_agg(item ORDER BY division DESC) FROM divisions), '[]'),
    'quality', (SELECT item FROM quality)
);

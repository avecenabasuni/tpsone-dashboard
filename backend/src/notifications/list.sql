-- $5 tab (inbox, unread or snoozed), $6 and $7 time and id of the last one on the previous page,
-- $8 page size.
, page AS (
    SELECT * FROM visible
    WHERE CASE $5 WHEN 'snoozed' THEN snoozed WHEN 'unread' THEN NOT snoozed AND read_at IS NULL
                  ELSE NOT snoozed END
      AND ($6::bigint IS NULL OR at < $6 OR (at = $6 AND id > $7))
    ORDER BY at DESC, id LIMIT $8
), ranked AS (
    SELECT l.*, row_number() OVER (PARTITION BY l.nid ORDER BY l.due, l.created_at, l.id) AS n
    FROM live l JOIN page ON page.id = l.nid
), cards AS (
    SELECT l.nid, jsonb_agg(jsonb_build_object(
        'id', l.id, 'kind', l.kind, 'state', l.state, 'due', l.due, 'count', l.count,
        'batch_id', CASE WHEN l.kind = 'google' AND l.count IS NOT NULL THEN l.subject END,
        'project', CASE WHEN l.project_id IS NOT NULL THEN jsonb_build_object(
            'id', l.project_id, 'tenant_id', l.tenant_id, 'customer', c.name,
            'products', coalesce((SELECT jsonb_agg(DISTINCT r.name) FROM project_products pp
                                  JOIN products r ON r.id = pp.product_id
                                  WHERE pp.project_id = l.project_id), '[]')) END,
        'certification', CASE WHEN e.id IS NOT NULL THEN
            jsonb_build_object('id', e.id, 'name', e.name, 'issuer', e.issuer) END,
        -- Who it is about: the owner in an escalation, otherwise the colleague who caused it.
        'person', CASE WHEN o.id IS NOT NULL THEN
            jsonb_build_object('id', o.id, 'short_name', o.short_name, 'full_name', o.full_name) END,
        -- Mentions are stored as @{id}; show the names instead.
        'excerpt', coalesce(left(w.summary, 300), (SELECT left(string_agg(coalesce('@' || u.short_name || substr(part, strpos(part, '}') + 1), part), '' ORDER BY i), 300)
                    FROM regexp_split_to_table(l.body, '(?=@\{)') WITH ORDINALITY AS t(part, i)
                    LEFT JOIN personnel u ON u.id = substring(part FROM '^@\{([A-Za-z0-9_-]+)\}')))
    ) ORDER BY l.n) AS items
    FROM ranked l
    LEFT JOIN customers c ON c.id = l.customer_id
    LEFT JOIN certifications e ON e.id = l.certification_id
    LEFT JOIN project_records w ON l.kind = 'follow_up' AND w.id = split_part(l.milestone, ':', 1)
    LEFT JOIN personnel o ON o.id = CASE WHEN l.escalation_id = l.nid THEN l.personnel_id
        WHEN l.kind = 'mention' THEN l.author_personnel_id ELSE l.actor_id END
    WHERE l.n <= 20
    GROUP BY l.nid
)
SELECT jsonb_build_object(
    'unread', (SELECT count(*) FROM visible WHERE NOT snoozed AND read_at IS NULL),
    'snoozed', (SELECT count(*) FROM visible WHERE snoozed),
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'kind', p.kind, 'at', p.at, 'read_at', p.read_at,
        'snoozed_until', CASE WHEN p.snoozed THEN p.snoozed_until END,
        'total', p.total, 'digest', p.data, 'items', coalesce(k.items, '[]')
    ) ORDER BY p.at DESC, p.id) FROM page p LEFT JOIN cards k ON k.nid = p.id), '[]')
)

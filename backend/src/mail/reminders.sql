-- Important unread items of one person that were reported after their previous reminder email.
-- Follows notifications/live.sql ($1 to $4); $5 time of the previous email.
, important AS (
    SELECT CASE WHEN v.kind = 'escalation' THEN 'escalation' ELSE l.kind END AS section,
           CASE WHEN v.kind = 'escalation' THEN l.escalated_at ELSE l.created_at END AS reported_at,
           l.kind, l.state, l.due, l.project_id, l.customer_id, l.certification_id, l.personnel_id, l.service_id
    FROM live l JOIN visible v ON v.id = l.nid
    WHERE v.read_at IS NULL AND NOT v.snoozed
)
SELECT jsonb_build_object(
    'section', i.section,
    'kind', i.kind,
    'project_id', i.project_id,
    'customer', c.name,
    'service_id', i.service_id,
    'products', coalesce(product.name,(SELECT string_agg(DISTINCT r.name, ', ') FROM project_products pp
                 JOIN products r ON r.id = pp.product_id WHERE pp.project_id = i.project_id)),
    'certification', e.name,
    'due', i.due,
    'person', CASE WHEN i.section = 'escalation' THEN o.short_name END)
FROM important i
LEFT JOIN customers c ON c.id = i.customer_id
LEFT JOIN renewal_services service ON service.id=i.service_id
LEFT JOIN products product ON product.id=service.product_id
LEFT JOIN certifications e ON e.id = i.certification_id
LEFT JOIN personnel o ON o.id = i.personnel_id
WHERE i.reported_at > $5
  AND NOT EXISTS (SELECT FROM notification_preferences p
                  WHERE p.personnel_id = $1 AND i.section = ANY(p.muted))
  AND (i.section IN ('escalation', 'overdue')
       OR (i.kind IN ('license', 'renewal', 'contract', 'certification') AND i.state IN ('past', '30'))
       OR (i.kind = 'poc' AND i.state = 'overdue'))
ORDER BY i.due, c.name, e.name

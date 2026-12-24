-- The deals that most need someone to act, for a board. Continues ../filter.sql.
-- $5 how many. A deal with a saved step that is not late yet is already being worked on.
, due AS MATERIALIZED (
  SELECT DISTINCT subject,kind FROM radar_due(ARRAY(SELECT radar_people($2)))
), rated AS (
  SELECT f.id, f.funnel_status, f.target_close_month, f.last_update, f.is_closed,
    coalesce((SELECT sum(CASE d.kind WHEN 'overdue' THEN 3 WHEN 'license' THEN 3 WHEN 'renewal' THEN 3
      WHEN 'poc' THEN 3 WHEN 'stale' THEN 2 ELSE 1 END) FROM due d WHERE d.subject=f.id),0) AS urgency,
    EXISTS(SELECT FROM due d WHERE d.subject=f.id AND d.kind='renewal') AS renewal
  FROM filtered f
)
SELECT r.id FROM rated r CROSS JOIN config c
WHERE (NOT r.is_closed OR r.renewal)
  AND NOT EXISTS(SELECT FROM project_records w WHERE w.project_id=r.id AND w.kind='action'
    AND w.status='open' AND w.created_by IS NOT NULL AND w.deadline>=c.today::text)
ORDER BY r.urgency + CASE r.funnel_status WHEN 'commit' THEN 2 WHEN 'in_funnel' THEN 1 ELSE 0 END DESC,
  nullif(r.target_close_month,'') NULLS LAST, r.last_update, r.id
LIMIT $5

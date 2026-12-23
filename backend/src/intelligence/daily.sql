WITH bounds AS (
 SELECT (floor((extract(epoch from now()) * 1000 + 25200000) / 86400000) * 86400000 - 25200000)::bigint AS start_ms,
        (now() AT TIME ZONE 'Asia/Jakarta')::date AS today
), visible AS (
 SELECT DISTINCT d.tenant_id FROM project_divisions d JOIN projects p ON p.id=d.project_id
 WHERE p.id=$3 AND p.deleted_at IS NULL AND d.tenant_id=any($1)
   AND d.owner_id IN (SELECT radar_people($2))
), records AS (
 SELECT r.* FROM project_records r JOIN visible v ON v.tenant_id=r.tenant_id WHERE r.project_id=$3
), resolved AS (
 SELECT DISTINCT r.id FROM records r JOIN audit_log l ON l.tenant_id=r.tenant_id
 AND ((l.entity='project_record' AND l.entity_id=r.id AND l.action='update'
       AND (l.changes_json::jsonb->'before'->>'status')='open'
       AND (l.changes_json::jsonb->'after'->>'status')='resolved')
   OR (l.entity='proposal' AND l.action='applied' AND l.changes_json::jsonb->>'kind'='resolution'
       AND l.changes_json::jsonb->>'result_id'=r.id))
 CROSS JOIN bounds b WHERE r.kind='blocker' AND l.at>=b.start_ms AND l.at<b.start_ms+86400000
)
SELECT jsonb_build_object(
 'date', b.today::text,
 'activities', (SELECT count(DISTINCT a.id) FROM activities a JOIN visible v ON v.tenant_id=a.tenant_id WHERE a.project_id=$3 AND a.personnel_id IN (SELECT radar_people($2)) AND a.created_at>=b.start_ms AND a.created_at<b.start_ms+86400000),
 'progress', (SELECT count(*) FROM records r WHERE r.kind IN ('update','milestone','decision','dependency') AND r.created_at>=b.start_ms AND r.created_at<b.start_ms+86400000),
 'new_blockers', (SELECT count(*) FROM records r WHERE r.kind='blocker' AND r.created_at>=b.start_ms AND r.created_at<b.start_ms+86400000),
 'resolved_blockers', (SELECT count(*) FROM resolved),
 'outstanding_actions', (SELECT count(*) FROM records r WHERE r.kind='action' AND r.status='open'),
 'pending_reviews', (SELECT count(DISTINCT c.id) FROM change_proposals c JOIN visible v ON v.tenant_id=c.tenant_id WHERE c.project_id=$3 AND (c.owner_id IS NULL OR c.owner_id=$4) AND (c.status IN ('pending','conflict') OR (c.automatic AND c.reconciliation))),
 'deadlines', (SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'summary',x.summary,'deadline',x.deadline,'deadline_time',x.deadline_time) ORDER BY x.deadline,x.deadline_time,x.id),'[]'::jsonb) FROM (SELECT r.id,r.summary,r.deadline,r.deadline_time FROM records r WHERE r.status='open' AND r.kind IN ('action','blocker') AND r.deadline>=b.today::text AND r.deadline<=(b.today+7)::text ORDER BY r.deadline,r.deadline_time,r.id LIMIT 5) x)
) FROM bounds b

-- Only expose scoped activities belonging to this reviewer/performer.
-- A stable citation wins over mutable summaries and dates.
SELECT jsonb_build_object('id',a.id,'summary',a.summary,'version',a.review_revision,
 'date',a.date,'unlinked',a.project_id is null,'same_event',m.same_event AND a.project_id IS NOT NULL)
FROM activities a CROSS JOIN LATERAL (
 SELECT coalesce(bool_or(e.id=n.id),false) same_event,count(*)>0 related
 FROM activity_evidence ae JOIN source_events e ON e.id=ae.event_id
 JOIN source_events n ON (n.tenant_id,n.source,n.conversation,n.external_id)
     =(e.tenant_id,e.source,e.conversation,e.external_id)
 JOIN proposal_evidence pe ON pe.event_id=n.id
 WHERE ae.activity_id=a.id AND pe.proposal_id=$6
) m
WHERE a.tenant_id=$1 AND a.personnel_id=$2 AND (a.project_id IS NOT DISTINCT FROM $3 OR a.project_id IS NULL OR $3 IS NULL)
 AND (m.related OR (a.date=$4 AND radar_similar(a.summary,$5))
   OR EXISTS(SELECT FROM activity_aliases x WHERE x.activity_id=a.id AND x.day=$4 AND radar_similar(x.summary,$5))
   OR EXISTS(SELECT FROM change_proposals c WHERE c.result_id=a.id AND c.draft->>'kind'='activity'
      AND c.draft->>'value'=$4 AND (radar_similar(c.draft->>'summary',$5) OR radar_similar(c.extraction->>'summary',$5))))
ORDER BY a.id FOR UPDATE OF a

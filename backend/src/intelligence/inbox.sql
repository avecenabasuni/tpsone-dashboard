SELECT c.draft || jsonb_build_object(
  'id',c.id,'project_id',c.project_id,'tenant_id',c.tenant_id,'status',c.status,
  'source',c.source,'created_at',c.created_at,'version',c.version,'reason',c.reason,
  'baseline',c.baseline-'work','current',radar_baseline(p),
  'evidence',(SELECT jsonb_agg(jsonb_build_object('sender',e.sender,'body',e.body,
    'occurred_at',e.occurred_at,'event_id',e.id,'revision',e.revision) ORDER BY e.occurred_at)
    FROM proposal_evidence pe JOIN source_events e ON e.id=pe.event_id
    WHERE pe.proposal_id=c.id AND e.project_id=p.id AND e.tenant_id=c.tenant_id))
FROM change_proposals c JOIN projects p ON p.id=c.project_id
JOIN project_divisions d ON d.project_id=p.id AND d.tenant_id=c.tenant_id
WHERE p.deleted_at IS NULL AND d.tenant_id=ANY($1) AND d.owner_id IN (SELECT radar_people($2))
AND ($3::text IS NULL OR p.id=$3) AND (c.owner_id IS NULL OR c.owner_id=$4)
ORDER BY (c.status IN ('pending','conflict')) DESC,c.created_at DESC LIMIT 300

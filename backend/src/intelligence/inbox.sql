SELECT c.draft || jsonb_build_object(
  'id',c.id,'project_id',c.project_id,'tenant_id',c.tenant_id,'status',c.status,
  'processing_mode',c.processing_mode,'classification',c.classification,'review_reason',c.review_reason,
  'automatic',c.automatic,'result_id',c.result_id,'batch_id',c.batch_id,'policy_revision',c.policy_revision,
  'related',case when c.related_owner is null or c.related_owner=$4 then c.related end,'conflict_code',c.conflict_code,'reconciliation',c.reconciliation,
  'source',c.source,'approved_at',c.approved_at,'created_at',c.created_at,'version',c.version,'reason',c.reason,
  'baseline',c.baseline-'work','current',radar_baseline(p),
  'evidence',(SELECT jsonb_agg(jsonb_build_object('sender',e.sender,'body',e.body,
    'ingested_at',e.ingested_at,'occurred_at',e.occurred_at,'event_id',e.id,'revision',e.revision) ORDER BY e.occurred_at)
    FROM proposal_evidence pe JOIN source_events e ON e.id=pe.event_id
    WHERE pe.proposal_id=c.id AND e.project_id=p.id AND e.tenant_id=c.tenant_id))
FROM change_proposals c JOIN projects p ON p.id=c.project_id
JOIN project_divisions d ON d.project_id=p.id AND d.tenant_id=c.tenant_id
WHERE p.deleted_at IS NULL AND d.tenant_id=ANY($1) AND d.owner_id IN (SELECT radar_people($2))
AND ($3::text IS NULL OR p.id=$3) AND (c.owner_id IS NULL OR c.owner_id=$4)
AND ($5::text IS NULL OR $5='all' OR ($5='active' AND (c.status IN ('pending','conflict') OR (c.automatic AND c.reconciliation))) OR ($5='automatic' AND c.automatic) OR ($5='reconcile' AND c.reconciliation) OR c.status=$5)
AND ($6::text IS NULL OR $6='all' OR c.source=$6)
AND ($7::text IS NULL OR $7='all' OR c.draft->>'kind'=$7)
ORDER BY (c.status IN ('pending','conflict')) DESC,c.created_at DESC,c.id DESC LIMIT $8 OFFSET $9

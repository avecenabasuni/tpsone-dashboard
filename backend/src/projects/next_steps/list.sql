-- What one person can do next on the deals that match: suggestions made for them and saved steps.
-- Continues ../filter.sql, where $4 is the deal, or NULL for a board over many deals.
-- $5 person, $6 admin, $7 owners whose deals the person may change, $8 age limit.
, people AS MATERIALIZED (SELECT radar_people($2) AS id), deals AS MATERIALIZED (
  SELECT f.id, f.revision, jsonb_build_object('id',f.id,'customer',f.customer_name,
    'products',coalesce((SELECT jsonb_agg(DISTINCT r.name) FROM project_products pp
      JOIN products r ON r.id=pp.product_id WHERE pp.project_id=f.id),'[]'),
    'can_edit',EXISTS(SELECT FROM project_divisions d WHERE d.project_id=f.id
      AND d.tenant_id=ANY($1) AND ($6 OR d.owner_id=ANY($7)))) AS view
  FROM filtered f
), steps AS (
  SELECT s.due,s.position,s.id,jsonb_build_object('id',s.id,'kind',s.kind,'title',s.title,'reason',s.reason,
    'due',s.due,'due_time',s.due_time,'subject',s.subject,'message',s.message,'created_at',s.created_at,
    'outdated',d.revision>s.revision,'deal',d.view,
    'contact',CASE s.contact
      WHEN 'sales' THEN (SELECT jsonb_build_object('type','sales','id',x.id,'name',x.name,'email',x.email)
        FROM projects p JOIN sales_people x ON x.id=p.sales_person_id WHERE p.id=s.project_id)
      WHEN 'customer' THEN jsonb_build_object('type','customer','id',NULL,'name',d.view->'customer','email',NULL)
      -- Only while the colleague still works on this deal.
      WHEN 'colleague' THEN (SELECT jsonb_build_object('type','colleague','id',o.id,'name',o.full_name,'email',o.email)
        FROM personnel o WHERE o.id=s.colleague_id AND o.active
          AND EXISTS(SELECT FROM project_divisions v WHERE v.project_id=s.project_id AND v.owner_id=o.id)) END) AS view
  FROM next_steps s JOIN deals d ON d.id=s.project_id
  WHERE s.personnel_id=$5 AND s.dismissed_at IS NULL
    AND s.created_at>$8 AND ($4 IS NOT NULL OR d.revision=s.revision)
  ORDER BY s.due,s.position,s.id LIMIT 20
), saved AS (
  SELECT r.deadline,r.deadline_time,r.id,jsonb_build_object('id',r.id,'summary',r.summary,'assignee',r.assignee,
    'deadline',r.deadline,'deadline_time',r.deadline_time,'version',r.version,'deal',d.view,'can_edit',v.can_edit) AS view
  FROM project_records r JOIN deals d ON d.id=r.project_id
  -- Work items belong to one team of a shared deal.
  JOIN LATERAL (SELECT $6 OR x.owner_id=ANY($7) AS can_edit FROM project_divisions x
    WHERE x.project_id=r.project_id AND x.tenant_id=r.tenant_id AND x.tenant_id=ANY($1)
      AND x.owner_id IN (SELECT id FROM people)) v ON true
  WHERE r.kind='action' AND r.status='open' AND ($4 IS NOT NULL OR r.created_by=$5)
  ORDER BY r.deadline,r.deadline_time,r.id LIMIT 10
)
SELECT jsonb_build_object(
  'items',coalesce((SELECT jsonb_agg(view ORDER BY due,position,id) FROM steps),'[]'),
  'saved',coalesce((SELECT jsonb_agg(view ORDER BY deadline,deadline_time,id) FROM saved),'[]'))

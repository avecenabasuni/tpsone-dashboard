-- What the AI may read about deals the person can open: no amounts, addresses or ids.
-- $1 deals in order, $2 tenant selection, $3 readable owners, $4 person.
WITH people AS MATERIALIZED (SELECT radar_people($3) AS id)
SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'revision',p.revision,'deal',jsonb_build_object(
  'customer',c.name,
  'products',(SELECT jsonb_agg(DISTINCT r.name) FROM project_products pp JOIN products r ON r.id=pp.product_id WHERE pp.project_id=p.id),
  'status',p.funnel_status,'closed',p.is_closed,'stage',p.current_stage,
  'stages',(SELECT jsonb_agg(jsonb_build_object('stage',s.stage,'date',s.date) ORDER BY s.date) FROM project_stages s WHERE s.project_id=p.id),
  'last_update',coalesce((SELECT max(s.date) FROM project_stages s WHERE s.project_id=p.id),
    (to_timestamp(p.created_at/1000.0) AT TIME ZONE 'Asia/Jakarta')::date::text),
  'deal_type',p.deal_type,'target_close',p.target_close_month,'deal_registration',nullif(btrim(p.deal_reg),''),
  'distributor',nullif(btrim(p.distributor),''),'licence_end',p.license_end,
  'poc',CASE WHEN p.poc_start IS NOT NULL THEN jsonb_build_object('start',p.poc_start,'end',p.poc_end,'result',p.poc_result) END,
  'sales',(SELECT x.name FROM sales_people x WHERE x.id=p.sales_person_id),
  'ps',(SELECT jsonb_build_object('name',o.full_name,'is_you',o.id=$4) FROM project_divisions d
    JOIN tenants t ON t.id=d.tenant_id JOIN personnel o ON o.id=d.owner_id
    WHERE d.project_id=p.id AND t.division='ps' ORDER BY o.id=$4 DESC,d.joined_at,o.id LIMIT 1),
  'tps',(SELECT jsonb_build_object('name',o.full_name,'is_you',o.id=$4) FROM project_divisions d
    JOIN tenants t ON t.id=d.tenant_id JOIN personnel o ON o.id=d.owner_id
    WHERE d.project_id=p.id AND t.division='tps' ORDER BY o.id=$4 DESC,d.joined_at,o.id LIMIT 1),
  'warnings',(SELECT jsonb_agg(DISTINCT jsonb_build_object('kind',w.kind,'state',w.state,'date',w.due))
    FROM radar_due(ARRAY(SELECT owner_id FROM project_divisions WHERE project_id=p.id)) w
    WHERE w.subject=p.id AND w.kind<>'follow_up'),
  'notes',nullif(left(p.notes,800),''),
  'comments',(SELECT jsonb_agg(jsonb_build_object('date',q.day,'by',q.author,'text',q.body) ORDER BY q.created_at)
    FROM (SELECT m.created_at,(to_timestamp(m.created_at/1000.0) AT TIME ZONE 'Asia/Jakarta')::date::text AS day,
        u.short_name AS author,left(regexp_replace(m.body,'@\{[^}]*\}','','g'),400) AS body
      FROM project_comments m JOIN personnel u ON u.id=m.author_personnel_id
      WHERE m.project_id=p.id AND m.deleted_at IS NULL ORDER BY m.created_at DESC,m.id LIMIT 6) q),
  'activities',(SELECT jsonb_agg(jsonb_build_object('date',q.date,'type',q.type,'by',q.author,'text',q.summary) ORDER BY q.date)
    FROM (SELECT a.date,coalesce(k.name,a.type) AS type,u.short_name AS author,left(a.summary,300) AS summary
      FROM activities a JOIN personnel u ON u.id=a.personnel_id LEFT JOIN activity_types k ON k.id=a.type
      WHERE a.project_id=p.id AND a.tenant_id=ANY($2) AND a.personnel_id IN (SELECT id FROM people)
      ORDER BY a.date DESC,a.created_at DESC LIMIT 6) q),
  'open_work',(SELECT jsonb_agg(jsonb_build_object('kind',q.kind,'text',left(q.summary,300),'by',q.assignee,'date',q.deadline))
    FROM (SELECT w.kind,w.summary,w.assignee,w.deadline FROM project_records w
      JOIN project_divisions v ON v.project_id=w.project_id AND v.tenant_id=w.tenant_id
      WHERE w.project_id=p.id AND w.status='open' AND w.kind IN ('action','blocker')
        AND w.tenant_id=ANY($2) AND v.owner_id IN (SELECT id FROM people)
      ORDER BY w.updated_at DESC,w.id LIMIT 8) q),
  'rejected',(SELECT jsonb_agg(q.title) FROM (SELECT n.title FROM next_steps n
      WHERE n.project_id=p.id AND n.personnel_id=$4 AND n.dismissed_at IS NOT NULL
      ORDER BY n.dismissed_at DESC LIMIT 5) q)
)) ORDER BY k.n),'[]')
FROM unnest($1::text[]) WITH ORDINALITY AS k(id,n)
JOIN projects p ON p.id=k.id AND p.deleted_at IS NULL JOIN customers c ON c.id=p.customer_id
WHERE EXISTS(SELECT FROM project_divisions d WHERE d.project_id=p.id AND d.tenant_id=ANY($2) AND d.owner_id IN (SELECT id FROM people))

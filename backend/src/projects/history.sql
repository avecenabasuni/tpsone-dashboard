-- D1 stage-date updates reference the stage id only. Recover deleted stages
-- from snapshots, then include edits from either format.
WITH stages AS (
  SELECT id,stage FROM project_stages WHERE project_id=$1
  UNION
  SELECT entity_id,changes_json::jsonb#>>'{snapshot,stage}' FROM audit_log
  WHERE entity='project_stage' AND action='delete' AND changes_json::jsonb#>>'{snapshot,project_id}'=$1
), logs AS (
  SELECT l.*,l.changes_json::jsonb data,s.stage
  FROM audit_log l LEFT JOIN stages s ON l.entity='project_stage' AND l.entity_id=s.id
  WHERE ((l.entity='project' AND l.entity_id=$1) OR s.id IS NOT NULL)
    AND l.changes_json::jsonb->>'applied' IS DISTINCT FROM 'false'
  ORDER BY l.at DESC,l.id DESC LIMIT 300
), events AS (
  SELECT DISTINCT ON (coalesce(data->>'event_id',id)) *
  FROM logs ORDER BY coalesce(data->>'event_id',id),at DESC,id DESC
), fields AS (
  SELECT l.id,k,side,v,CASE
    WHEN v='null'::jsonb THEN NULL
    WHEN k='customer_id' THEN (SELECT name FROM customers WHERE id=v#>>'{}')
    WHEN k='owner_id' THEN (SELECT full_name FROM personnel WHERE id=v#>>'{}')
    WHEN k='sales_person_id' THEN (SELECT name FROM sales_people WHERE id=v#>>'{}')
    WHEN k='sales_division_id' THEN (SELECT name FROM sales_divisions WHERE id=v#>>'{}')
  END AS label
  FROM events l CROSS JOIN (VALUES ('before'),('after')) sides(side)
  CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(l.data->side)='object' THEN l.data->side ELSE '{}' END) x(k,v)
  WHERE l.entity='project' AND l.action='update'
), edits AS (
  SELECT id,k,jsonb_object_agg(side,CASE
    WHEN k IN ('customer_id','owner_id','sales_person_id','sales_division_id') AND v<>'null'::jsonb
       THEN to_jsonb(coalesce(label,'(sudah dihapus)'))
    WHEN jsonb_typeof(v)='string' AND length(v#>>'{}')>160 THEN to_jsonb(left(v#>>'{}',160)||'…')
    ELSE v END) value
  FROM fields GROUP BY id,k
  UNION ALL
  SELECT l.id,'products',jsonb_object_agg(side,names)
  FROM events l CROSS JOIN (VALUES ('before','removed'),('after','added')) sides(side,action_key)
  CROSS JOIN LATERAL (
    SELECT string_agg(coalesce(p.name,'(sudah dihapus)'),', ' ORDER BY i.n) names
    FROM jsonb_array_elements_text(l.data->'product_ids'->action_key) WITH ORDINALITY i(pid,n)
    LEFT JOIN products p ON p.id=i.pid
  ) prod WHERE l.data?'product_ids' AND l.action='update'
  GROUP BY l.id
)
SELECT jsonb_build_object(
 'id',e.id,'at',e.at,'source',e.source,
 'actor',jsonb_build_object('id',u.id,'short_name',u.short_name),
 'kind',CASE WHEN e.entity='project_stage' THEN CASE e.action WHEN 'create' THEN 'stage_added' WHEN 'update' THEN 'stage_changed' ELSE 'stage_removed' END
             WHEN data?'division_joined' THEN 'division_joined' WHEN data?'division_left' THEN 'division_left'
             WHEN e.action='create' THEN 'created' WHEN e.action='delete' THEN 'deleted' ELSE 'updated' END,
 'detail',CASE WHEN e.stage='poc' THEN 'POC' WHEN e.stage IS NOT NULL THEN initcap(replace(e.stage,'_',' '))
               WHEN data#>>'{after,copied_from}' IS NOT NULL THEN 'Dibuat saat tim keluar dari deal bersama'
               WHEN data#>>'{after,renewal_of}' IS NOT NULL THEN 'Renewal dari deal sebelumnya' ELSE t.name END,
 'changes',CASE WHEN e.entity='project_stage' THEN jsonb_build_array(jsonb_build_object('field','date',
     'before',coalesce(data#>'{before,date}',data#>'{snapshot,date}'),'after',coalesce(data#>'{after,date}',data->'date')))
   ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('field',k,'before',value->'before','after',value->'after') ORDER BY k)
                  FROM edits WHERE id=e.id),'[]') END
)
FROM events e JOIN personnel u ON u.id=e.actor_personnel_id
LEFT JOIN tenants t ON t.id=coalesce(data#>>'{division_joined,tenant_id}',data#>>'{division_left,tenant_id}')
WHERE e.action<>'update' OR e.entity='project_stage' OR data?'division_joined' OR data?'division_left'
  OR EXISTS(SELECT FROM edits WHERE id=e.id)
ORDER BY e.at DESC,e.id DESC

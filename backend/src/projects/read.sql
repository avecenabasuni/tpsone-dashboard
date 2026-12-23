-- One page of the Funnel list. Continues filter.sql.
-- $5 accessible tenants, $6 editable owners (admin bypass via $7), $8 page size, $9 offset.
, sorted AS (
  SELECT * FROM filtered
  ORDER BY
    CASE WHEN $3->>'sort'='stale_desc' THEN is_closed END,
    CASE WHEN $3->>'sort'='stale_desc' THEN last_update END,
    CASE WHEN $3->>'sort'='created_desc' THEN created_at END DESC,
    CASE WHEN $3->>'sort'='customer_asc' THEN customer_name END,
    CASE WHEN $3->>'sort'='deal_value_idr_desc' THEN deal_currency='IDR' END DESC,
    CASE WHEN $3->>'sort'='deal_value_usd_desc' THEN deal_currency='USD' END DESC,
    CASE WHEN $3->>'sort' IN ('deal_value_idr_desc','deal_value_usd_desc') THEN deal_value END DESC,
    CASE WHEN coalesce($3->>'sort','') NOT IN ('stale_desc','created_desc') THEN updated_at END DESC,
    id DESC
  LIMIT $8 OFFSET $9
), page AS (
  SELECT sorted.*,row_number() OVER () AS position FROM sorted
)
SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),
  'items',coalesce(jsonb_agg(
    (to_jsonb(p)-ARRAY['position','customer_name','tenant_name','created_date','last_activity','tenant_id','owner_id','customer_id','sales_division_id','sales_person_id','dropped_on','deleted_at','created_by','renewed_from'])
    || jsonb_build_object(
      'customer',jsonb_build_object('id',p.customer_id,'name',p.customer_name),
      'tenant',jsonb_build_object('id',p.tenant_id,'name',CASE WHEN p.tenant_id=ANY($5) THEN p.tenant_name ELSE '' END),
      'owner',jsonb_build_object('id',o.id,'full_name',o.full_name,'short_name',o.short_name),
      'sales_person',CASE WHEN s.id IS NOT NULL THEN jsonb_build_object('id',s.id,'name',s.name) END,
      'sales_division',CASE WHEN sd.id IS NOT NULL THEN jsonb_build_object('id',sd.id,'code',sd.code) END,
      'products',coalesce(pr.products,'[]'),'product_ids',coalesce(pr.ids,'[]'),'is_bundle',pr.bundle,
      'priority',CASE WHEN p.bant_total>=75 THEN 'high' WHEN p.bant_total>=50 THEN 'medium' ELSE 'low' END,
      'poc_decision',CASE WHEN p.bant_total>=75 THEN 'approve' WHEN p.bant_total>=50 THEN 'review' ELSE 'reject' END,
      'divisions',dv.divisions,'can_edit',dv.can_edit,'can_delete',dv.can_delete
    )
    || CASE WHEN $4 IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('stages',coalesce(
      (SELECT jsonb_agg(jsonb_build_object('id',s.id,'stage',s.stage,'date',s.date)
        ORDER BY s.date DESC, array_position(ARRAY['presentation','demo_solution','sizing','assessment','poc','tech_proposal','close_won','close_lost'],s.stage) DESC)
       FROM project_stages s WHERE s.project_id=p.id),'[]')) END
    ORDER BY p.position
  ),'[]'))
FROM page p
JOIN personnel o ON o.id=p.owner_id
LEFT JOIN sales_people s ON s.id=p.sales_person_id
LEFT JOIN sales_divisions sd ON sd.id=p.sales_division_id
CROSS JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'active',r.active,'color',r.color) ORDER BY r.name) AS products,
    jsonb_agg(r.id ORDER BY r.name) AS ids, count(*)>=2 AS bundle
  FROM project_products pp JOIN products r ON pp.product_id=r.id WHERE pp.project_id=p.id
) pr
CROSS JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object(
     'tenant',jsonb_build_object('id',t.id,'name',t.name),'division',t.division,
     'owner',jsonb_build_object('id',u.id,'full_name',u.full_name,'short_name',u.short_name),
     'is_origin',t.id=p.tenant_id,'can_leave',t.id<>p.tenant_id AND NOT p.is_closed AND t.id=ANY($1) AND allowed
   ) ORDER BY d.joined_at,d.tenant_id) AS divisions,
   bool_or(allowed) AS can_edit,bool_or(allowed AND t.id=p.tenant_id) AS can_delete
  FROM project_divisions d JOIN tenants t ON d.tenant_id=t.id JOIN personnel u ON d.owner_id=u.id
  CROSS JOIN LATERAL (SELECT $7::bool OR (t.id=ANY($5) AND u.id=ANY($6)) AS allowed) rights
  WHERE d.project_id=p.id
) dv

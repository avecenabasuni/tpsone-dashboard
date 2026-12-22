-- Deals the user may read that match the Funnel filters. Shared by read.sql and summary.sql.
-- $1 tenant selection, $2 readable owners, $3 query, $4 optional project id.
WITH config AS (
  SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today,
    coalesce((SELECT value_json::int FROM app_settings WHERE key='stale_days'),14) AS stale,
    coalesce((SELECT value_json::int FROM app_settings WHERE key='poc_warn_days'),30) AS warn
), visible AS (
  SELECT p.*, c.name AS customer_name, t.name AS tenant_name,
         (to_timestamp(p.created_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS created_date,
         dates.first_activity, dates.last_activity, coalesce(dates.closed_on,p.dropped_on)::date AS closed_on
  FROM projects p JOIN customers c ON p.customer_id=c.id JOIN tenants t ON t.id=p.tenant_id
  CROSS JOIN LATERAL (
    SELECT min(s.date)::date AS first_activity,max(s.date)::date AS last_activity,
      max(s.date) FILTER(WHERE s.stage IN ('close_won','close_lost')) AS closed_on
    FROM project_stages s WHERE s.project_id=p.id
  ) dates
  WHERE p.deleted_at IS NULL AND ($4::text IS NULL OR p.id=$4)
    AND EXISTS(SELECT FROM project_divisions d WHERE d.project_id=p.id AND d.tenant_id=ANY($1) AND d.owner_id IN (SELECT radar_people($2)))
    AND ($3::jsonb->>'tps' IS NULL OR p.owner_id=$3->>'tps')
    AND ($3->>'division' IS NULL OR p.sales_division_id=$3->>'division')
    AND ($3->>'stage' IS NULL OR p.current_stage=$3->>'stage')
    AND ($3->>'funnel_status' IS NULL OR p.funnel_status=$3->>'funnel_status')
    AND ($3->>'deal_type' IS NULL OR p.deal_type=$3->>'deal_type')
    AND ($3->>'target_quarter' IS NULL OR to_char((p.target_close_month||'-01')::date,'YYYY-"Q"Q')=$3->>'target_quarter')
    AND ($3->>'shared' IS NULL OR (SELECT count(*) FROM project_divisions d WHERE d.project_id=p.id)>1)
    AND ($3->>'product' IS NULL OR EXISTS(SELECT FROM project_products pp WHERE pp.project_id=p.id AND pp.product_id=ANY(ARRAY(
      -- Every team's product of the same brand, however it is spelled.
      SELECT r.id FROM products r WHERE radar_product_key(r.name)=(SELECT radar_product_key(x.name) FROM products x WHERE x.id=$3->>'product')))))
    AND ($3->>'q' IS NULL OR strpos(c.normalized_name,$3->>'q')>0)
), measured AS (
  SELECT v.*, coalesce(last_activity,created_date) AS last_update,
    coalesce(closed_on,today) - coalesce(last_activity,created_date) AS days_since_update,
    coalesce(closed_on,today) - coalesce(first_activity,created_date) AS aging_card,
    coalesce(poc_end::date,closed_on,today) - poc_start::date AS aging_poc,
    bant_budget+bant_authority+bant_need+bant_timeline AS bant_total
  FROM visible v
  CROSS JOIN config
), filtered AS MATERIALIZED (
  SELECT m.*, NOT is_closed AND days_since_update>stale AS is_stale,
    coalesce(current_stage='poc' AND NOT is_closed AND aging_poc>warn,false) AS is_poc_too_long
  FROM measured m
  CROSS JOIN config
  WHERE CASE $3->>'status' WHEN 'open' THEN NOT is_closed WHEN 'closed' THEN is_closed
    WHEN 'needs_update' THEN NOT is_closed AND days_since_update>stale ELSE true END
)

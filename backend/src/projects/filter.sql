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
    AND EXISTS(SELECT FROM project_divisions d JOIN tenants dt ON dt.id=d.tenant_id
      WHERE d.project_id=p.id AND d.tenant_id=ANY($1) AND d.owner_id IN (SELECT radar_people($2))
        AND ($3::jsonb->>'team' IS NULL OR dt.division=$3->>'team'))
    -- Older saved views and dashboard links use "tps" for any owner, including PS.
    AND ($3::jsonb->>'tps' IS NULL OR EXISTS(SELECT FROM project_divisions d WHERE d.project_id=p.id AND d.owner_id=$3->>'tps'))
    AND ($3->>'tps_owner' IS NULL OR EXISTS(
      SELECT FROM project_divisions d JOIN tenants dt ON dt.id=d.tenant_id
      WHERE d.project_id=p.id AND dt.division='tps' AND d.owner_id=$3->>'tps_owner'))
    AND ($3->>'ps_owner' IS NULL OR EXISTS(
      SELECT FROM project_divisions d JOIN tenants dt ON dt.id=d.tenant_id
      WHERE d.project_id=p.id AND dt.division='ps' AND d.owner_id=$3->>'ps_owner'))
    AND ($3->>'division' IS NULL OR p.sales_division_id=$3->>'division')
    AND ($3->>'stage' IS NULL OR p.current_stage=$3->>'stage')
    AND ($3->>'funnel_status' IS NULL OR p.funnel_status=$3->>'funnel_status')
    AND ($3->>'deal_type' IS NULL OR p.deal_type=$3->>'deal_type')
    AND ($3->>'target_quarter' IS NULL OR to_char((p.target_close_month||'-01')::date,'YYYY-"Q"Q')=$3->>'target_quarter')
    AND ($3->>'shared' IS NULL OR (SELECT count(*) FROM project_divisions d WHERE d.project_id=p.id)>1)
    AND ($3->>'product' IS NULL OR EXISTS(SELECT FROM project_products pp WHERE pp.project_id=p.id AND pp.product_id=ANY(ARRAY(
      -- Every team's product of the same brand, however it is spelled.
      SELECT r.id FROM products r WHERE radar_product_key(r.name)=(SELECT radar_product_key(x.name) FROM products x WHERE x.id=$3->>'product')))))
    AND CASE $3->>'focus'
      WHEN 'overdue' THEN NOT p.is_closed AND nullif(p.target_close_month,'') < to_char(now() AT TIME ZONE 'Asia/Jakarta','YYYY-MM')
      WHEN 'no_deal_reg' THEN p.funnel_status IN ('in_funnel','commit') AND coalesce(btrim(p.deal_reg),'')=''
      WHEN 'license' THEN p.funnel_status NOT IN ('lost','dropped')
        AND p.license_end::date - (now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN -90 AND 90
      WHEN 'no_value' THEN NOT p.is_closed AND p.deal_value=0
      WHEN 'no_target_close' THEN NOT p.is_closed AND nullif(p.target_close_month,'') IS NULL
      WHEN 'no_deal_type' THEN NOT p.is_closed AND p.deal_type IS NULL
      WHEN 'no_distributor' THEN NOT p.is_closed AND coalesce(btrim(p.distributor),'')=''
      ELSE true END
    AND ($3->>'q' IS NULL OR strpos(c.normalized_name,$3->>'q')>0 OR strpos(lower(coalesce(p.project_name,'')),$3->>'project_q')>0)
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
    AND ($3->>'report_filter' IS NULL OR EXISTS (
      SELECT FROM (SELECT split_part($3->>'report_filter', ':', 1) AS month,
                          split_part($3->>'report_filter', ':', 2) AS metric) r
      WHERE (r.month='ALL' OR to_char(m.created_date,'YYYY-MM')=r.month
             OR EXISTS (SELECT FROM project_stages s WHERE s.project_id=m.id AND left(s.date,length(r.month))=r.month))
        AND CASE r.metric
          WHEN 'projects_handled' THEN true
          WHEN 'pipeline_count' THEN NOT m.is_closed
          WHEN 'bundle' THEN (SELECT count(*) FROM project_products pp WHERE pp.project_id=m.id)>=2
          ELSE EXISTS (SELECT FROM project_stages s WHERE s.project_id=m.id
            AND (r.month='ALL' OR left(s.date,length(r.month))=r.month)
            AND (s.stage=r.metric OR (r.metric='win_rate' AND s.stage IN ('close_won','close_lost'))))
        END
    ))
    AND ($3->>'poc_quarter' IS NULL OR (m.poc_result IN ('success','failed') AND
      to_char(coalesce(nullif(m.poc_end,''), (SELECT e.next_date FROM (
        SELECT s.stage, lead(s.date) OVER (ORDER BY s.date, array_position(ARRAY['presentation','demo_solution','sizing','assessment','poc','tech_proposal','close_won','close_lost'],s.stage)) AS next_date
        FROM project_stages s WHERE s.project_id=m.id
      ) e WHERE e.stage='poc' LIMIT 1))::date,'YYYY-"Q"Q')=$3->>'poc_quarter'))
    AND ($3->>'closed_quarter' IS NULL OR to_char(closed_on,'YYYY-"Q"Q')=$3->>'closed_quarter')
    -- Same rule as poc_attention in reports/technical.sql.
    AND ($3->>'focus' IS DISTINCT FROM 'poc' OR (
      NOT is_closed AND current_stage='poc' AND (
        poc_start::date<today-warn OR (nullif(poc_result,'') IS NULL AND poc_end::date<today))
    ) OR (
      nullif(poc_result,'') IS NULL AND poc_start IS NOT NULL AND (
        (is_closed AND closed_on>=date_trunc('quarter',today))
        OR (NOT is_closed AND (poc_end::date<today OR current_stage='tech_proposal')))
    ))
)

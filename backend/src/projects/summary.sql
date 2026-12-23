-- Totals of every deal in the filtered Funnel list. Continues filter.sql; $5 is the rate year.
, money AS MATERIALIZED (
  SELECT f.id, f.funnel_status, m.idr, m.usd
  FROM filtered f JOIN radar_deal_money((SELECT array_agg(id) FROM filtered), $5) m ON m.project_id=f.id
), statuses AS (
  SELECT status, ord, count(id) AS count, jsonb_build_object('idr',coalesce(round(sum(idr)),0),'usd',coalesce(round(sum(usd)),0)) AS value
  FROM unnest(ARRAY['above_funnel','in_funnel','commit','won','lost','dropped']) WITH ORDINALITY AS s(status,ord)
  LEFT JOIN money ON funnel_status=status
  GROUP BY status, ord
), products AS (
  -- A deal is split evenly over its products. Every spelling of a brand is one bar.
  SELECT min(product_id) AS product_id, min(brand) AS name, count(DISTINCT project_id) AS count,
    round(sum(idr)) AS idr, round(sum(usd)) AS usd
  FROM radar_deal_shares((SELECT array_agg(id) FROM filtered), $5)
  GROUP BY radar_brand_key(brand)
)
SELECT jsonb_build_object(
  'total',(SELECT count(*) FROM filtered),
  'usd_idr_rate',(SELECT usd_idr FROM target_rates WHERE year=$5),
  'statuses',(SELECT jsonb_agg(jsonb_build_object('status',status,'count',count,'value',value) ORDER BY ord) FROM statuses),
  'products',coalesce((SELECT jsonb_agg(jsonb_build_object('product_id',product_id,'name',name,'count',count,
    'value',jsonb_build_object('idr',idr,'usd',usd)) ORDER BY idr DESC, usd DESC, count DESC, name) FROM products),'[]'))

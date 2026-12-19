-- One row per visible division of a deal. Put the original owner first for
-- the deduplicated attention lists when the originating team is selected.
SELECT p.id, d.tenant_id, d.owner_id, o.short_name, c.name AS customer_name,
       p.deal_value, p.deal_currency, p.is_closed,
       to_char(created.day, 'YYYY-MM') AS created_month,
       (SELECT count(*) FROM project_products pp WHERE pp.project_id = p.id) >= 2 AS bundle,
       coalesce(s.stages, '{}') AS stages,
       $3::text::date - coalesce(s.last_date, created.day) AS since_update,
       CASE WHEN p.current_stage = 'poc'
            THEN coalesce(p.poc_end::date, $3::text::date) - p.poc_start::date END AS poc_days
FROM project_divisions d
JOIN projects p ON p.id = d.project_id
JOIN personnel o ON o.id = d.owner_id
JOIN customers c ON c.id = p.customer_id
CROSS JOIN LATERAL (
    SELECT (to_timestamp(p.created_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS day
) created
CROSS JOIN LATERAL (
    SELECT jsonb_object_agg(stage, left(date,7)) AS stages, max(date)::date AS last_date
    FROM project_stages WHERE project_id = p.id
) s
WHERE d.tenant_id = ANY($1) AND d.owner_id IN (SELECT radar_people($2)) AND p.deleted_at IS NULL
ORDER BY p.id, (d.tenant_id = p.tenant_id) DESC, d.tenant_id;

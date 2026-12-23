-- $1 deal, $2 teams the person may open, $3 readable owners.
WITH people AS MATERIALIZED (SELECT radar_people($3) AS id), chain AS (
    -- Only the parts of the chain this person may open.
    SELECT p.id, p.renewed_from, p.funnel_status, p.license_end FROM projects p
    WHERE p.deleted_at IS NULL
      AND (p.renewed_from = $1 OR p.id = (SELECT renewed_from FROM projects WHERE id = $1))
      AND EXISTS (SELECT FROM project_divisions d WHERE d.project_id = p.id AND d.tenant_id = ANY($2)
                  AND d.owner_id IN (SELECT id FROM people))
)
SELECT jsonb_build_object(
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'state', s.state, 'due', s.due) ORDER BY s.kind), '[]')
              FROM (SELECT DISTINCT kind, state, due
                    FROM radar_due(ARRAY(SELECT owner_id FROM project_divisions WHERE project_id = $1))
                    WHERE subject = $1 AND kind IN ('renewal', 'next_stage')) s),
    'renews', (SELECT jsonb_build_object('id', id, 'funnel_status', funnel_status, 'license_end', license_end)
               FROM chain WHERE renewed_from IS DISTINCT FROM $1 LIMIT 1),
    'renewed_by', (SELECT jsonb_build_object('id', id, 'funnel_status', funnel_status, 'license_end', license_end)
                   FROM chain WHERE renewed_from = $1 LIMIT 1)
)

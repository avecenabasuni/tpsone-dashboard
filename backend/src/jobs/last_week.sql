-- $1 teams, $2 readable owners, $3 first day, $4 day after the last one (YYYY-MM-DD).
WITH people AS MATERIALIZED (SELECT radar_people($2) AS id), deals AS (
    SELECT DISTINCT p.id, (to_timestamp(p.created_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date::text AS created_on
    FROM projects p JOIN project_divisions d ON d.project_id = p.id
    WHERE p.deleted_at IS NULL AND d.tenant_id = ANY($1) AND d.owner_id IN (SELECT id FROM people)
)
SELECT jsonb_build_object(
    'created', (SELECT count(*) FROM deals WHERE created_on >= $3 AND created_on < $4),
    'won', (SELECT count(*) FROM deals d JOIN project_stages s ON s.project_id = d.id
            WHERE s.stage = 'close_won' AND s.date >= $3 AND s.date < $4),
    'activities', (SELECT count(*) FROM activities a
                   WHERE a.tenant_id = ANY($1) AND a.personnel_id IN (SELECT id FROM people)
                     AND a.date >= $3 AND a.date < $4)
)

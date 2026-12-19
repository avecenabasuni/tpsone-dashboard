-- $1 selected teams, $2 readable personnel (already restricted by the TPS filter),
-- $3 month or NULL, $4 today in Jakarta, $5 first Monday in the chart.
WITH members AS (
    SELECT m.personnel_id, m.tenant_id, m.active AND t.status = 'active' AS active,
           CASE WHEN p.active THEN m.active ELSE m.tenant_id = (
               SELECT h.tenant_id FROM tenant_members h
               WHERE h.personnel_id = m.personnel_id
               ORDER BY h.updated_at DESC, h.tenant_id LIMIT 1
           ) END AS sees_certs
    FROM tenant_members m
    JOIN tenants t ON t.id = m.tenant_id
    JOIN personnel p ON p.id = m.personnel_id
    WHERE m.tenant_id = ANY($1) AND m.personnel_id IN (SELECT radar_people($2))
), memberships AS (
    SELECT personnel_id,
           array_agg(tenant_id) FILTER (WHERE active) AS active_teams,
           array_agg(tenant_id) FILTER (WHERE sees_certs) AS cert_teams
    FROM members GROUP BY personnel_id
), certs AS (
    SELECT c.*, ($3::text IS NULL OR left(date,7) = $3) AS in_month
    FROM certifications c
    JOIN memberships m USING (personnel_id)
    WHERE m.cert_teams IS NOT NULL
), recap AS (
    SELECT personnel_id, jsonb_build_object(
        'training', count(*) FILTER (WHERE kind = 'training'),
        'certification', count(*) FILTER (WHERE kind = 'certification'),
        'training_planned', count(*) FILTER (WHERE kind = 'training' AND status = 'planned'),
        'training_done', count(*) FILTER (WHERE kind = 'training' AND status = 'done'),
        'certification_planned', count(*) FILTER (WHERE kind = 'certification' AND status = 'planned'),
        'certification_passed', count(*) FILTER (WHERE kind = 'certification' AND status = 'pass'),
        'certification_failed', count(*) FILTER (WHERE kind = 'certification' AND status = 'failed'),
        'ongoing', count(*) FILTER (WHERE status = 'ongoing')
    ) AS counts
    FROM certs WHERE in_month GROUP BY personnel_id
), expiring AS (
    SELECT personnel_id, jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'expiry', expiry
    ) ORDER BY expiry, id) AS certs
    FROM certs WHERE expiry::date BETWEEN $4::text::date AND $4::text::date + 90
    GROUP BY personnel_id
), activity AS (
    -- Historical rows still qualify a former member for the ALL breakdown,
    -- even when they fall outside the last 12 weeks shown in the chart.
    SELECT personnel_id, tenant_id, (date::date - $5::text::date) / 7 AS week,
           count(*) FILTER (WHERE date >= $5) AS n
    FROM activities
    WHERE tenant_id = ANY($1) AND personnel_id IN (SELECT radar_people($2))
      AND ($3 IS NULL OR left(date,7) = $3)
    GROUP BY personnel_id, tenant_id, week
), productivity AS (
    SELECT personnel_id, array_agg(DISTINCT tenant_id) AS activity_teams,
           jsonb_agg(jsonb_build_array(week,n)) AS buckets
    FROM activity GROUP BY personnel_id
)
SELECT p.id, p.short_name, p.full_name, p.active, p.role,
       coalesce(m.active_teams, '{}') AS active_teams,
       coalesce(m.cert_teams, '{}') AS cert_teams,
       coalesce(a.activity_teams, '{}') AS activity_teams,
       coalesce(a.buckets, '[]') AS buckets, r.counts,
       coalesce(e.certs, '[]') AS expiring
FROM personnel p
LEFT JOIN memberships m ON m.personnel_id = p.id
LEFT JOIN recap r ON r.personnel_id = p.id
LEFT JOIN productivity a ON a.personnel_id = p.id
LEFT JOIN expiring e ON e.personnel_id = p.id
WHERE p.id IN (SELECT radar_people($2))
ORDER BY lower(p.short_name), p.id;

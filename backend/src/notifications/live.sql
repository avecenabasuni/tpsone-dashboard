-- Notifications of one person with the items that still need action. $1 person, $2 teams the person may
-- open, $3 readable owners, $4 now. Shared by list.sql and the unread count.
WITH mine AS MATERIALIZED (
    SELECT n.id AS nid, r.* FROM notifications n JOIN reminders r ON r.notification_id = n.id
    WHERE n.personnel_id = $1 AND r.resolved_at IS NULL
    UNION ALL
    SELECT n.id, r.* FROM notifications n JOIN reminders r ON r.escalation_id = n.id
    WHERE n.personnel_id = $1 AND r.resolved_at IS NULL
), due AS MATERIALIZED (
    SELECT * FROM radar_due(ARRAY(SELECT DISTINCT personnel_id FROM mine))
), people AS MATERIALIZED (
    SELECT radar_people($3) AS id
), live AS MATERIALIZED (
    SELECT m.*,
           CASE WHEN m.kind = 'google' AND m.subject = 'reconnect' THEN 'reconnect'
                WHEN m.kind = 'backup' THEN
                    (SELECT CASE WHEN b.state = 'failed' THEN 'failed' ELSE 'late' END
                     FROM backup_runs b ORDER BY b.started_at DESC, b.id DESC LIMIT 1)
                WHEN m.kind='contract' THEN alert.days::text
                ELSE d.state END AS state,
           -- For the Google scan the scanned day, for backups the day of the last good run.
           CASE m.kind WHEN 'google' THEN g.day
                WHEN 'backup' THEN
                    (to_timestamp(nullif(m.milestone, '0')::bigint / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date::text
                WHEN 'contract' THEN alert.ends_on::text
                ELSE d.due END AS due,
           g.count, p.id AS project_id, coalesce(p.customer_id,service.customer_id) AS customer_id,
           coalesce(team.tenant_id,alert.tenant_id) AS tenant_id, service.id AS service_id,
           e.id AS certification_id, c.body, c.author_personnel_id
    FROM mine m
    LEFT JOIN due d USING (personnel_id, kind, subject, milestone)
    LEFT JOIN renewal_alerts alert ON m.kind='contract' AND alert.service_id=m.subject
        AND alert.service_id IN (SELECT subject FROM mine WHERE kind='contract')
        AND alert.personnel_id=m.personnel_id AND alert.milestone=m.milestone
        AND alert.tenant_id=ANY($2) AND alert.personnel_id IN (SELECT id FROM people)
    LEFT JOIN renewal_services service ON service.id=alert.service_id
    LEFT JOIN project_comments c ON m.kind = 'mention' AND c.id = m.subject
        AND c.deleted_at IS NULL AND c.mentions_json::jsonb ? $1
    LEFT JOIN certifications e ON m.kind = 'certification' AND e.id = m.subject
        AND e.personnel_id IN (SELECT id FROM people)
    LEFT JOIN projects p ON p.deleted_at IS NULL AND p.id = CASE m.kind
        WHEN 'contract' THEN NULL WHEN 'mention' THEN c.project_id WHEN 'certification' THEN NULL WHEN 'dq' THEN NULL WHEN 'google' THEN NULL ELSE m.subject END
    -- Candidates of a nightly scan that still wait for the owner of the batch.
    LEFT JOIN LATERAL (
        SELECT nullif(count(*), 0) AS count, min(b.from_date) AS day
        FROM import_candidates i JOIN import_batches b ON b.id = i.batch_id
        WHERE m.kind = 'google' AND i.batch_id = m.subject AND i.personnel_id = $1
          AND i.status = 'pending' AND i.target <> 'ignore'
    ) g ON true
    LEFT JOIN LATERAL (
        -- Reading rights as in projects/filter.sql, over every team instead of the selected ones.
        SELECT v.tenant_id FROM project_divisions v
        WHERE v.project_id = p.id AND v.tenant_id = ANY($2) AND v.owner_id IN (SELECT id FROM people)
        ORDER BY v.owner_id = m.personnel_id DESC, v.tenant_id LIMIT 1
    ) team ON true
    WHERE CASE m.kind
        WHEN 'google' THEN CASE WHEN m.subject = 'reconnect' THEN EXISTS (
            SELECT FROM google_autoscan s WHERE s.personnel_id = $1 AND s.last_state = 'reconnect')
            ELSE g.count IS NOT NULL END
        WHEN 'contract' THEN service.id IS NOT NULL AND
            (m.notification_id=m.nid OR EXISTS (SELECT FROM personnel manager
                WHERE manager.id=m.personnel_id AND manager.supervisor_id=$1))
        WHEN 'certification' THEN d.subject IS NOT NULL AND e.id IS NOT NULL
        WHEN 'mention' THEN team.tenant_id IS NOT NULL
        WHEN 'dq' THEN d.subject IS NOT NULL
        -- Work items belong to one team of a shared deal.
        WHEN 'follow_up' THEN d.subject IS NOT NULL AND EXISTS (
            SELECT FROM project_records w JOIN project_divisions v
                ON v.project_id = w.project_id AND v.tenant_id = w.tenant_id
            WHERE w.id = split_part(m.milestone, ':', 1) AND w.project_id = p.id
              AND v.tenant_id = ANY($2) AND v.owner_id IN (SELECT id FROM people))
        WHEN 'assigned' THEN team.tenant_id IS NOT NULL AND EXISTS (
            SELECT FROM project_divisions v WHERE v.project_id = p.id AND v.owner_id = $1)
        WHEN 'backup' THEN
            EXISTS (SELECT FROM personnel w WHERE w.id = $1 AND w.role = 'admin')
            AND NOT EXISTS (SELECT FROM backup_runs b
                            WHERE b.state = 'ok' AND b.started_at > m.milestone::bigint)
        ELSE d.subject IS NOT NULL AND team.tenant_id IS NOT NULL END
), visible AS MATERIALIZED (
    SELECT n.*, l.state, CASE WHEN l.nid IS NULL THEN 0 ELSE 1 END AS total,
           coalesce(n.snoozed_until > $4, false) AS snoozed,
           -- A snoozed notification returns to the top when its time is up.
           greatest(n.created_at, CASE WHEN n.snoozed_until <= $4 THEN n.snoozed_until END) AS at
    FROM notifications n LEFT JOIN live l ON l.nid = n.id
    WHERE n.personnel_id = $1
      AND CASE WHEN n.kind = 'digest' THEN
              -- The figures are stored, so a summary wider than the person's current role stays hidden.
              CASE n.data->>'scope'
                  WHEN 'company' THEN $3->>'role' <> 'team'
                  WHEN 'team' THEN $3->>'role' <> 'team' OR jsonb_array_length($3->'ids') > 1
                  ELSE true END
          ELSE l.nid IS NOT NULL END
)

-- Scheduled checks, previews and the notification inbox must agree on who can act.
CREATE FUNCTION radar_renewal_days() RETURNS int[]
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT ARRAY(SELECT value::int FROM jsonb_array_elements_text(coalesce(
        (SELECT value_json::jsonb FROM app_settings WHERE key='renewal_days'),
        '[120,90,60,30]'::jsonb)) ORDER BY value::int DESC)
$$;

-- One current window per period. A late import never replays earlier windows.
-- Keep the same milestone after expiry so escalation isn't reset at midnight.
CREATE VIEW renewal_alerts AS
SELECT DISTINCT ON (r.id, recipient.personnel_id)
       r.id AS service_id, r.seq, r.ends_on, recipient.personnel_id,
       recipient.tenant_id, recipient.division, stage.days,
       concat_ws(':', stage.days, r.ends_on, r.seq) AS milestone
FROM renewal_register r
JOIN renewal_services service ON service.id=r.id
JOIN LATERAL (
    SELECT min(n) AS days FROM unnest(radar_renewal_days()) n
    WHERE r.ends_on-r.today <= n
) stage ON stage.days IS NOT NULL
CROSS JOIN LATERAL (
    SELECT r.ps_id AS personnel_id, r.tenant_id, 'ps' AS division, 1 AS rank
    UNION ALL
    SELECT d.owner_id, d.tenant_id, 'tps', 2 FROM project_divisions d
    WHERE d.project_id=r.source_id AND stage.days<=90
    UNION ALL
    SELECT service.technical_owner_id, service.technical_team_id, 'tps', 2
    WHERE r.source_id IS NULL AND stage.days<=90
    UNION ALL
    SELECT r.marketing_owner_id, r.marketing_team_id, 'marketing', 3 WHERE stage.days<=60
) recipient
JOIN tenants t ON t.id=recipient.tenant_id AND t.division=recipient.division AND t.status='active'
JOIN personnel p ON p.id=recipient.personnel_id AND p.active
JOIN tenant_members m ON m.tenant_id=t.id AND m.personnel_id=p.id AND m.active
WHERE r.status='pending' AND r.ends_on>=r.today-90
ORDER BY r.id, recipient.personnel_id, recipient.rank, recipient.tenant_id;

-- Retain the delivery history even after the notification centre prunes old rows.
-- An inbox entry is not proof of email delivery or of the recipient reading it.
CREATE TABLE renewal_alert_log (
    id text PRIMARY KEY,
    service_id text NOT NULL REFERENCES renewal_services(id) ON DELETE CASCADE,
    milestone text NOT NULL,
    happened_at bigint NOT NULL,
    escalation boolean NOT NULL,
    recipient_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE
);
CREATE INDEX renewal_alert_history ON renewal_alert_log(service_id, happened_at DESC);
CREATE INDEX renewal_period_end ON renewal_periods(ends_on,service_id);

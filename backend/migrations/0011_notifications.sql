-- Reminders, notifications and scheduled jobs.

-- One row per scheduled run, so a restart or a second server never repeats a finished job.
CREATE TABLE job_runs (
    job text NOT NULL,
    run_key text NOT NULL,
    state text NOT NULL CHECK (state IN ('running', 'done', 'failed')),
    attempts int NOT NULL DEFAULT 1,
    -- A running job owns the row until this time; a failed one may be retried after it.
    lease_until bigint NOT NULL,
    started_at bigint NOT NULL,
    finished_at bigint,
    PRIMARY KEY (job, run_key)
);

-- What a person sees in the panel. Customer names are never copied here: they are read together
-- with the deal, so a person who loses access to a deal also loses its notification.
CREATE TABLE notifications (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
    kind text NOT NULL,
    -- Weekly summaries only: the figures of that Monday.
    data jsonb,
    created_at bigint NOT NULL,
    read_at bigint,
    snoozed_until bigint
);
CREATE INDEX notifications_personnel_idx ON notifications (personnel_id, created_at DESC);
-- One summary per person and week, also when two admins start the job at the same time.
CREATE UNIQUE INDEX notifications_digest_uq ON notifications (personnel_id, (data->>'week')) WHERE kind = 'digest';

-- One row per person and occurrence. The milestone tells occurrences of the same subject apart, such
-- as a licence that enters its last 30 days after it was reported at 60.
CREATE TABLE reminders (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
    kind text NOT NULL,
    subject text NOT NULL,
    milestone text NOT NULL,
    actor_id text REFERENCES personnel(id) ON DELETE SET NULL,
    -- Empty when the person muted this kind. The row still counts for the escalation.
    notification_id text REFERENCES notifications(id) ON DELETE SET NULL,
    escalation_id text REFERENCES notifications(id) ON DELETE SET NULL,
    created_at bigint NOT NULL,
    escalated_at bigint,
    resolved_at bigint,
    UNIQUE (personnel_id, kind, subject, milestone)
);
CREATE INDEX reminders_notification_idx ON reminders (notification_id);
CREATE INDEX reminders_escalation_idx ON reminders (escalation_id);
CREATE INDEX reminders_open_idx ON reminders (created_at) WHERE resolved_at IS NULL;

CREATE TABLE notification_preferences (
    personnel_id text PRIMARY KEY REFERENCES personnel(id) ON DELETE CASCADE,
    muted text[] NOT NULL DEFAULT '{}',
    updated_at bigint NOT NULL
);

-- What needs action right now, per person; NULL means everyone. The panel joins this live, so an item
-- disappears as soon as the deal is updated. Rules match projects/filter.sql and reports/*.sql.
CREATE FUNCTION radar_due(people text[])
RETURNS TABLE (personnel_id text, kind text, subject text, milestone text, state text, due text)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH config AS (
        SELECT today, today::text AS today_text, to_char(today, 'YYYY-MM') AS this_month,
               date_trunc('quarter', today)::date::text AS this_quarter,
               (today + 3)::text AS soon, (today - warn)::text AS long_before,
               (today - stale)::text AS stale_before,
               (today - 90)::text AS past_from, (today + 30)::text AS in_30,
               (today + 60)::text AS in_60, (today + 90)::text AS in_90
        FROM (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today,
                     coalesce((SELECT value_json::int FROM app_settings WHERE key = 'stale_days'), 14) AS stale,
                     coalesce((SELECT value_json::int FROM app_settings WHERE key = 'poc_warn_days'), 30) AS warn) d
    ), links AS MATERIALIZED (
        -- Owners who are still active members of an active team.
        SELECT d.project_id, d.owner_id, t.division
        FROM project_divisions d
        JOIN tenants t ON t.id = d.tenant_id AND t.status = 'active'
        JOIN personnel o ON o.id = d.owner_id AND o.active
        JOIN tenant_members m ON m.tenant_id = d.tenant_id AND m.personnel_id = d.owner_id AND m.active
        WHERE people IS NULL OR d.owner_id = ANY(people)
    ), deals AS MATERIALIZED (
        SELECT p.id, NOT p.is_closed AS open, p.funnel_status, p.current_stage,
               nullif(p.target_close_month, '') AS target_month,
               nullif(btrim(p.deal_reg), '') AS deal_reg, nullif(p.license_end, '') AS license_end,
               nullif(p.poc_start, '') AS poc_start, nullif(p.poc_end, '') AS poc_end,
               nullif(p.poc_result, '') AS poc_result,
               coalesce(h.closed_on, p.dropped_on) AS closed_on,
               coalesce(h.last_date,
                        (to_timestamp(p.created_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date::text) AS last_update,
               (SELECT array_agg(DISTINCT t.division) FROM project_divisions d
                JOIN tenants t ON t.id = d.tenant_id WHERE d.project_id = p.id) AS divisions
        FROM projects p
        CROSS JOIN LATERAL (
            SELECT max(s.date) AS last_date,
                   max(s.date) FILTER (WHERE s.stage IN ('close_won', 'close_lost')) AS closed_on
            FROM project_stages s WHERE s.project_id = p.id
        ) h
        WHERE p.deleted_at IS NULL AND p.id IN (SELECT project_id FROM links)
    ), rated AS MATERIALIZED (
        SELECT d.*,
               CASE WHEN d.license_end < c.today_text THEN 'past'
                    WHEN d.license_end <= c.in_30 THEN '30'
                    WHEN d.license_end <= c.in_60 THEN '60' ELSE '90' END AS licence,
               CASE WHEN d.poc_result IS NULL AND d.open AND d.current_stage = 'poc'
                         AND d.poc_end < c.today_text THEN 'overdue'
                    WHEN d.open AND d.current_stage = 'poc' AND d.poc_start < c.long_before THEN 'long'
                    WHEN d.poc_result IS NULL AND d.poc_start IS NOT NULL
                         AND (d.poc_end < c.today_text OR NOT d.open OR d.current_stage = 'tech_proposal')
                         AND (d.open OR d.closed_on >= c.this_quarter) THEN 'unresolved'
                    WHEN d.poc_result IS NULL AND d.open AND d.current_stage = 'poc'
                         AND d.poc_end <= c.soon THEN 'soon' END AS poc
        FROM deals d CROSS JOIN config c
    ), found AS (
        -- Division: who acts on it. Strict rules never fall back to the other division.
        SELECT id, divisions, 'overdue' AS kind, 'ps' AS division, false AS strict,
               target_month AS milestone, NULL AS state, target_month AS due
        FROM rated, config c WHERE open AND target_month < c.this_month
        UNION ALL
        SELECT id, divisions, 'license', 'ps', false, licence || ':' || license_end, licence, license_end
        FROM rated, config c WHERE funnel_status NOT IN ('lost', 'dropped') AND license_end BETWEEN c.past_from AND c.in_90
        UNION ALL
        SELECT id, divisions, 'deal_reg', 'ps', true, '', NULL, NULL
        FROM rated, config c WHERE open AND funnel_status IN ('in_funnel', 'commit') AND deal_reg IS NULL
        UNION ALL
        SELECT id, divisions, 'poc', 'tps', false, poc || ':' || coalesce(poc_end, poc_start, ''), poc, coalesce(poc_end, poc_start)
        FROM rated, config c WHERE poc IS NOT NULL
        UNION ALL
        SELECT id, divisions, 'stale', NULL, false, last_update, NULL, last_update
        FROM rated, config c WHERE open AND last_update < c.stale_before
    )
    SELECT DISTINCT l.owner_id, f.kind, f.id, f.milestone, f.state, f.due
    FROM found f JOIN links l ON l.project_id = f.id
    WHERE f.division IS NULL OR l.division = f.division
       OR (NOT f.strict AND NOT f.division = ANY(f.divisions))
    UNION ALL
    SELECT e.personnel_id, 'certification', e.id, x.state || ':' || e.expiry, x.state, e.expiry
    FROM certifications e JOIN personnel o ON o.id = e.personnel_id AND o.active
    CROSS JOIN config c
    CROSS JOIN LATERAL (SELECT CASE WHEN e.expiry < c.today_text THEN 'past'
                                    WHEN e.expiry <= c.in_30 THEN '30' ELSE '90' END AS state) x
    WHERE (people IS NULL OR e.personnel_id = ANY(people))
      AND e.kind = 'certification' AND e.status = 'pass'
      AND e.expiry BETWEEN (c.today - 30)::text AND c.in_90
      AND NOT EXISTS (
          -- Already renewed: the same certificate with a later expiry date.
          SELECT FROM certifications n
          WHERE n.personnel_id = e.personnel_id AND n.kind = 'certification' AND n.status = 'pass'
            AND lower(btrim(n.name)) = lower(btrim(e.name)) AND lower(btrim(n.issuer)) = lower(btrim(e.issuer))
            AND (n.expiry > e.expiry OR nullif(n.expiry, '') IS NULL)
      )
$$;

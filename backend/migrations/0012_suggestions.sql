-- Suggestions on a deal: a renewal before a licence ends, and the stage its POC data already shows.
-- Nothing changes on the deal until a person accepts.

ALTER TABLE projects ADD COLUMN renewed_from text REFERENCES projects(id) ON DELETE SET NULL;
CREATE INDEX projects_renewed_from_idx ON projects (renewed_from) WHERE renewed_from IS NOT NULL;

-- A rejected suggestion belongs to the deal, so a shared deal is not asked about twice. The value
-- (licence end date or stage) lets a new licence period or stage suggest again.
CREATE TABLE suggestion_dismissals (
    project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('renewal', 'next_stage')),
    value text NOT NULL,
    dismissed_by text REFERENCES personnel(id) ON DELETE SET NULL,
    dismissed_at bigint NOT NULL,
    PRIMARY KEY (project_id, kind, value)
);

-- Same rules as in 0011, plus renewal, next_stage and dq. A won deal now gets a renewal suggestion
-- instead of a licence reminder.
CREATE OR REPLACE FUNCTION radar_due(people text[])
RETURNS TABLE (personnel_id text, kind text, subject text, milestone text, state text, due text)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH config AS (
        SELECT today, today::text AS today_text, to_char(today, 'YYYY-MM') AS this_month,
               date_trunc('quarter', today)::date::text AS this_quarter,
               (date_trunc('month', today) - interval '1 month')::date AS last_month,
               extract(day FROM today) > 5 AS month_settled,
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
        SELECT p.id, p.customer_id, p.created_at, h.stages, NOT p.is_closed AS open, p.funnel_status, p.current_stage,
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
            SELECT max(s.date) AS last_date, coalesce(array_agg(s.stage), '{}') AS stages,
                   max(s.date) FILTER (WHERE s.stage IN ('close_won', 'close_lost')) AS closed_on
            FROM project_stages s WHERE s.project_id = p.id
        ) h
        WHERE p.deleted_at IS NULL AND p.id IN (SELECT project_id FROM links)
    ), brands AS MATERIALIZED (
        SELECT id, radar_product_key(name) AS brand FROM products
    ), renewed AS MATERIALIZED (
        -- Continued already: from the suggestion, or by hand for the same customer and brand.
        SELECT d.id FROM deals d JOIN projects n ON n.renewed_from = d.id AND n.deleted_at IS NULL
        UNION
        SELECT d.id FROM deals d CROSS JOIN config c
        JOIN projects n ON n.customer_id = d.customer_id AND n.deal_type = 'renewal' AND n.id <> d.id
            AND n.created_at > d.created_at AND n.renewed_from IS NULL AND n.deleted_at IS NULL
        JOIN project_products x ON x.project_id = d.id JOIN brands xb ON xb.id = x.product_id
        JOIN project_products y ON y.project_id = n.id JOIN brands yb ON yb.id = y.product_id
        WHERE d.funnel_status = 'won' AND d.license_end BETWEEN c.past_from AND c.in_90 AND xb.brand = yb.brand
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
                         AND d.poc_end <= c.soon THEN 'soon' END AS poc,
               -- The stage that the recorded POC dates and result already show.
               CASE WHEN NOT d.open THEN NULL
                    WHEN d.poc_result = 'success' AND d.current_stage = 'poc'
                         AND NOT 'tech_proposal' = ANY(d.stages) THEN 'tech_proposal'
                    WHEN d.poc_result IS NULL AND d.poc_start <= c.today_text
                         AND NOT d.stages && ARRAY['poc', 'tech_proposal'] THEN 'poc' END AS next_stage
        FROM deals d CROSS JOIN config c
    ), found AS (
        -- Division: who acts on it. Strict rules never fall back to the other division.
        SELECT id, divisions, 'overdue' AS kind, 'ps' AS division, false AS strict,
               target_month AS milestone, NULL AS state, target_month AS due
        FROM rated, config c WHERE open AND target_month < c.this_month
        UNION ALL
        SELECT id, divisions, 'license', 'ps', false, licence || ':' || license_end, licence, license_end
        FROM rated, config c WHERE open AND license_end BETWEEN c.past_from AND c.in_90
        UNION ALL
        SELECT id, divisions, 'renewal', 'ps', false, licence || ':' || license_end, licence, license_end
        FROM rated, config c WHERE funnel_status = 'won' AND license_end BETWEEN c.past_from AND c.in_90
            AND id NOT IN (SELECT id FROM renewed)
        UNION ALL
        SELECT id, divisions, 'next_stage', 'tps', false, next_stage, next_stage, CASE next_stage WHEN 'poc' THEN poc_start ELSE poc_end END
        FROM rated, config c WHERE next_stage IS NOT NULL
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
    WHERE (f.division IS NULL OR l.division = f.division
           OR (NOT f.strict AND NOT f.division = ANY(f.divisions)))
      AND NOT EXISTS (
          SELECT FROM suggestion_dismissals s
          WHERE s.project_id = f.id AND s.kind = f.kind
            AND s.value = CASE f.kind WHEN 'renewal' THEN f.due ELSE f.state END)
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
    UNION ALL
    -- Company targets are kept by admins. Without the DQ report every target chart shows a false gap.
    SELECT o.id, 'dq', to_char(c.last_month, 'YYYY-MM'), '', NULL, to_char(c.last_month, 'YYYY-MM')
    FROM config c JOIN personnel o ON o.active AND o.role = 'admin' AND (people IS NULL OR o.id = ANY(people))
    WHERE c.month_settled AND (
        SELECT sum(t.months[extract(month FROM c.last_month)::int]) > 0
           AND sum(t.actuals[extract(month FROM c.last_month)::int]) = 0
        FROM product_targets t WHERE t.year = extract(year FROM c.last_month))
$$;

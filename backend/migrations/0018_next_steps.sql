-- Next steps that AI suggests for a deal, and a reminder once a saved one is due.

-- Kept by admins, so an email or invitation to a sales person starts with the right address.
ALTER TABLE sales_people ADD COLUMN email text;

-- Suggestions belong to one person: what the AI read for them can include work of a team that a
-- colleague on the same deal may not open. Nothing happens until that person acts on one.
CREATE TABLE next_steps (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
    project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    position int NOT NULL,
    kind text NOT NULL CHECK (kind IN ('meeting', 'message', 'task')),
    title text NOT NULL,
    reason text NOT NULL,
    due text NOT NULL,
    due_time text,
    -- Who to approach. Names and addresses are read live, never taken from the AI.
    contact text CHECK (contact IN ('sales', 'customer', 'colleague')),
    colleague_id text REFERENCES personnel(id) ON DELETE CASCADE,
    subject text,
    message text,
    -- projects.revision when it was made, to tell when the deal has moved on since.
    revision bigint NOT NULL,
    created_at bigint NOT NULL,
    dismissed_at bigint,
    CHECK ((contact IS NOT DISTINCT FROM 'colleague') = (colleague_id IS NOT NULL))
);
CREATE INDEX next_steps_person_idx ON next_steps (personnel_id, project_id);
CREATE INDEX next_steps_project_idx ON next_steps (project_id);

-- The person who saved a next step, and who is reminded of it. Empty for reviewed updates.
ALTER TABLE project_records ADD COLUMN created_by text REFERENCES personnel(id) ON DELETE SET NULL;
CREATE INDEX project_records_saved_idx ON project_records (created_by, deadline)
    WHERE created_by IS NOT NULL AND status = 'open';

-- Adds the saved next steps to the rules of 0012.
ALTER FUNCTION radar_due(text[]) RENAME TO radar_due_rules;
CREATE FUNCTION radar_due(people text[])
RETURNS TABLE (personnel_id text, kind text, subject text, milestone text, state text, due text)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT * FROM radar_due_rules(people)
    UNION ALL
    -- The milestone names the record, so two steps on one deal stay apart, and moving the date
    -- reminds again.
    SELECT r.created_by, 'follow_up', r.project_id, r.id || ':' || r.deadline, NULL, r.deadline
    FROM project_records r
    JOIN projects p ON p.id = r.project_id AND p.deleted_at IS NULL
    JOIN personnel o ON o.id = r.created_by AND o.active
    WHERE r.kind = 'action' AND r.status = 'open'
      AND r.deadline <= (now() AT TIME ZONE 'Asia/Jakarta')::date::text
      AND (people IS NULL OR r.created_by = ANY(people))
$$;

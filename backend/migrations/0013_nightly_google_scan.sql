-- People who let the Google scan run every night. A row means switched on; switching off deletes it.
CREATE TABLE google_autoscan (
    personnel_id text PRIMARY KEY REFERENCES personnel(id) ON DELETE CASCADE,
    enabled_at bigint NOT NULL,
    -- Last day (YYYY-MM-DD, Jakarta) whose agenda and mail were scanned completely.
    last_day text,
    -- Nights in a row that the next day could not be scanned. That day is given up after three.
    failures int NOT NULL DEFAULT 0,
    last_run_at bigint,
    last_state text CHECK (last_state IN ('ok', 'reconnect', 'failed', 'budget'))
);

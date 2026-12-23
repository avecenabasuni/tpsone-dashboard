-- Office email and database backups.

ALTER TABLE notification_preferences
    ADD COLUMN email_digest boolean NOT NULL DEFAULT true,
    ADD COLUMN email_reminders boolean NOT NULL DEFAULT true;

-- What still has to be mailed. No subject, text or address: the message is built when it is sent,
-- so resolved items and lost access are respected.
CREATE TABLE email_outbox (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('digest', 'reminders')),
    dedupe_key text NOT NULL UNIQUE,
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'sent', 'failed', 'skipped')),
    attempts int NOT NULL DEFAULT 0,
    -- Not before this time. While a server is sending, this is its lease.
    available_at bigint NOT NULL,
    created_at bigint NOT NULL,
    sent_at bigint
);
CREATE INDEX email_outbox_queued_idx ON email_outbox (available_at) WHERE state = 'queued';
CREATE INDEX email_outbox_personnel_idx ON email_outbox (personnel_id, kind, created_at);

-- Written by backend/backup/backup.sh after every run.
CREATE TABLE backup_runs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    started_at bigint NOT NULL,
    finished_at bigint NOT NULL,
    state text NOT NULL CHECK (state IN ('ok', 'failed')),
    size_bytes bigint,
    restore_checked boolean NOT NULL DEFAULT false,
    error_code text
);
CREATE INDEX backup_runs_started_idx ON backup_runs (started_at DESC);

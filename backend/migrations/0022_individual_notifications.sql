-- Keep one original ID per group, preferring a live reminder. Every other occurrence
-- inherits the recipient and the exact read, snooze and delivery state of its group.
-- Owner and supervisor links are independent, including on the same reminder.
LOCK TABLE notifications, reminders IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE split_notifications ON COMMIT DROP AS
WITH links AS (
    SELECT r.id AS reminder, r.resolved_at, r.created_at, link.nid, link.supervisor
    FROM reminders r
    CROSS JOIN LATERAL (VALUES (r.notification_id, false), (r.escalation_id, true)) link(nid, supervisor)
    WHERE link.nid IS NOT NULL
), numbered AS (
    SELECT *, row_number() OVER (
        PARTITION BY nid ORDER BY resolved_at NULLS FIRST, created_at DESC, reminder
    ) AS position
    FROM links
)
SELECT reminder, supervisor, nid, gen_random_uuid()::text AS new_id
FROM numbered WHERE position > 1;

INSERT INTO notifications (id, personnel_id, kind, data, created_at, read_at, snoozed_until)
SELECT s.new_id, n.personnel_id, n.kind, n.data, n.created_at, n.read_at, n.snoozed_until
FROM split_notifications s JOIN notifications n ON n.id = s.nid;

UPDATE reminders r SET notification_id = s.new_id
FROM split_notifications s WHERE NOT s.supervisor AND r.id = s.reminder;
UPDATE reminders r SET escalation_id = s.new_id
FROM split_notifications s WHERE s.supervisor AND r.id = s.reminder;

DROP INDEX reminders_notification_idx;
DROP INDEX reminders_escalation_idx;
CREATE UNIQUE INDEX reminders_notification_idx ON reminders (notification_id);
CREATE UNIQUE INDEX reminders_escalation_idx ON reminders (escalation_id);

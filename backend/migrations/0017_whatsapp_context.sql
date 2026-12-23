ALTER TABLE project_records ADD COLUMN deadline_time text
    CHECK (deadline_time IS NULL OR (deadline IS NOT NULL AND deadline_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));

-- Derived links are distinct from human confirmations. Delete them on number changes.
CREATE TABLE whatsapp_lid_links (
    account_scope text NOT NULL,
    sender text NOT NULL CHECK (sender ~ '^[0-9]+@lid$'),
    personnel_id text NOT NULL REFERENCES personnel_whatsapp(personnel_id) ON DELETE CASCADE,
    PRIMARY KEY(account_scope,sender)
);
CREATE FUNCTION radar_clear_lids() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM whatsapp_lid_links WHERE personnel_id=OLD.personnel_id;
    RETURN NEW;
END $$;
CREATE TRIGGER clear_changed_lids AFTER UPDATE OF phone ON personnel_whatsapp
FOR EACH ROW WHEN (OLD.phone IS DISTINCT FROM NEW.phone) EXECUTE FUNCTION radar_clear_lids();

CREATE OR REPLACE FUNCTION radar_wa_identity(scope_key text, sender_key text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN count(DISTINCT personnel_id)>1 THEN '' ELSE min(personnel_id) END
    FROM (
        SELECT personnel_id FROM personnel_whatsapp WHERE phone=radar_wa_phone(sender_key)
        UNION ALL
        SELECT personnel_id FROM whatsapp_identities WHERE account_scope=scope_key AND sender=sender_key
        UNION ALL
        SELECT personnel_id FROM whatsapp_lid_links WHERE account_scope=scope_key AND sender=sender_key
    ) candidates
$$;

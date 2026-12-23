-- Keep private contact data out of generic personnel JSON, exports and audit snapshots.
CREATE TABLE personnel_whatsapp (
    personnel_id text PRIMARY KEY REFERENCES personnel(id) ON DELETE CASCADE,
    phone text NOT NULL UNIQUE CHECK (phone ~ '^[1-9][0-9]{7,14}$')
);

-- Accept Indonesian local mobile numbers and international digits. A LID is
-- opaque even if its numeric part looks exactly like a registered phone.
CREATE FUNCTION radar_wa_phone(raw text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
    WITH cleaned AS (
        SELECT translate(regexp_replace(btrim(raw), '(:[0-9]+)?@(c[.]us|s[.]whatsapp[.]net)$', ''), ' ()-', '') AS n
    )
    SELECT CASE WHEN n ~ '^08[0-9]{8,11}$' THEN '62' || substr(n,2)
                WHEN n ~ '^[+]?628[0-9]{8,11}$' THEN ltrim(n,'+')
                WHEN n ~ '^[+]?[1-9][0-9]{7,14}$' AND ltrim(n,'+') NOT LIKE '62%' THEN ltrim(n,'+')
           END FROM cleaned
$$;

-- NULL = unresolved. Empty ID = contradictory evidence, never fall back to a name.
CREATE FUNCTION radar_wa_identity(scope_key text, sender_key text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN count(DISTINCT personnel_id)>1 THEN '' ELSE min(personnel_id) END
    FROM (
        SELECT personnel_id FROM personnel_whatsapp WHERE phone=radar_wa_phone(sender_key)
        UNION ALL
        SELECT personnel_id FROM whatsapp_identities WHERE account_scope=scope_key AND sender=sender_key
    ) candidates
$$;

ALTER TABLE source_events ADD COLUMN captured_sender_id text;

-- A reassigned number must not transfer an earlier contributor's evidence.
CREATE FUNCTION radar_event_identity(e source_events) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN NOT e.sender_verifiable THEN NULL
        WHEN e.captured_sender_id IS NOT NULL AND e.captured_sender_id IS DISTINCT FROM current_id THEN ''
        ELSE current_id END
    FROM (SELECT radar_wa_identity(e.account_scope,e.sender) AS current_id) resolved
$$;

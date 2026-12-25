-- Only the account/session digest is persisted. No QR, API key or account number.
ALTER TABLE integration_connections ADD COLUMN managed_scope text;

CREATE FUNCTION radar_wa_scope(mode_key text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN mode_key='managed' THEN
        (SELECT managed_scope FROM integration_connections WHERE provider='whatsapp')
    ELSE mode_key END
$$;

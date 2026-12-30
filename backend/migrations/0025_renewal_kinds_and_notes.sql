-- Retain existing service identities, periods, and history.
ALTER TABLE renewal_services
    DROP CONSTRAINT renewal_services_kind_check,
    ADD CONSTRAINT renewal_services_kind_check CHECK (
        kind IN ('principal', 'jsl', 'license', 'subscription', 'managed_services', 'other')
    ),
    ADD COLUMN notes text CHECK (char_length(notes) <= 2000);

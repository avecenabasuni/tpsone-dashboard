-- One global SMTP configuration. Never expose it through generic app settings.
CREATE TABLE smtp_settings (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    enabled boolean NOT NULL,
    encrypted_config text NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0)
);

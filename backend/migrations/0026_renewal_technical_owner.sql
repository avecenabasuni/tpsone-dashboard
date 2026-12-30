-- Manual contracts may record a technical partner without granting deal access.
ALTER TABLE renewal_services
    ADD COLUMN technical_team_id text REFERENCES tenants(id),
    ADD COLUMN technical_owner_id text REFERENCES personnel(id),
    ADD CONSTRAINT renewal_technical_pair CHECK
        ((technical_team_id IS NULL) = (technical_owner_id IS NULL));

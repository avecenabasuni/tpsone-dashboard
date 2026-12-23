-- Retain legacy health history. A disabled team must never be opted in by migration.
ALTER TABLE project_sources DROP CONSTRAINT project_sources_tenant_id_provider_fkey;
ALTER TABLE project_sources ADD FOREIGN KEY (tenant_id) REFERENCES tenants(id);
UPDATE project_sources s SET enabled=s.enabled AND c.status='enabled',
    routines='[]', routine_owner=NULL, routine_sender=NULL
    FROM integration_connections c WHERE (s.tenant_id,s.provider)=(c.tenant_id,c.provider);
ALTER TABLE integration_connections RENAME TO legacy_team_connections;
CREATE TABLE integration_connections (LIKE legacy_team_connections INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
ALTER TABLE integration_connections DROP COLUMN tenant_id,
    ADD PRIMARY KEY(provider), ADD FOREIGN KEY(configured_by) REFERENCES personnel(id),
    ADD COLUMN activated_at bigint;
INSERT INTO integration_connections(provider,status,policy_revision)
    SELECT 'whatsapp','disabled',coalesce(max(policy_revision),0)+1 FROM legacy_team_connections;
ALTER TABLE project_sources ADD FOREIGN KEY(provider) REFERENCES integration_connections(provider);
-- An opaque sender ID is meaningful only within the approved account.
CREATE TABLE whatsapp_identities (
    account_scope text NOT NULL, sender text NOT NULL,
    personnel_id text NOT NULL REFERENCES personnel(id),
    confirmed_by text NOT NULL REFERENCES personnel(id), confirmed_at bigint NOT NULL,
    PRIMARY KEY(account_scope,sender)
);

-- A pasted transcript cannot establish a live gateway identity or validate live automation.
ALTER TABLE source_events ADD COLUMN sender_verifiable boolean NOT NULL DEFAULT false;

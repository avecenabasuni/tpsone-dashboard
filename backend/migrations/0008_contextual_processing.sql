-- The existing enabled/disabled switch is the outer gate. Existing enabled
-- installations start in Shadow. No historical message gains write authority.
ALTER TABLE integration_connections
 ADD COLUMN processing_mode text NOT NULL DEFAULT 'shadow' CHECK (processing_mode IN ('shadow','assisted')),
 ADD COLUMN interval_minutes integer NOT NULL DEFAULT 20 CHECK (interval_minutes BETWEEN 15 AND 30),
 ADD COLUMN window_minutes integer NOT NULL DEFAULT 30 CHECK (window_minutes BETWEEN 5 AND 120),
 ADD COLUMN policy_revision bigint NOT NULL DEFAULT 1,
 ADD COLUMN configured_by text REFERENCES personnel(id);
ALTER TABLE project_sources
 ADD COLUMN routine_sender text,
 ADD COLUMN routine_owner text REFERENCES personnel(id),
 ADD COLUMN routines jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(routines)='array');
ALTER TABLE source_events
 ADD COLUMN account_scope text,
 ADD COLUMN policy_revision bigint,
 ADD COLUMN captured_mode text CHECK(captured_mode IN ('shadow','assisted')),
 ADD COLUMN batch_id text,
 ADD COLUMN processed_at bigint;
UPDATE source_events e SET account_scope=s.account_scope,captured_mode='shadow'
 FROM project_sources s WHERE e.source='whatsapp' AND e.tenant_id=s.tenant_id
 AND e.project_id=s.project_id AND e.conversation=s.group_id AND e.source=s.provider;
CREATE INDEX source_context ON source_events(tenant_id,project_id,source,conversation,occurred_at)
 WHERE state IN ('queued','processing','processed');
ALTER TABLE change_proposals
 ADD COLUMN processing_mode text CHECK(processing_mode IN ('shadow','assisted')),
 ADD COLUMN classification text,
 ADD COLUMN review_reason text,
 ADD COLUMN automatic boolean NOT NULL DEFAULT false,
 ADD COLUMN batch_id text,
 ADD COLUMN policy_revision bigint,
 ADD COLUMN applied_by text REFERENCES personnel(id);
CREATE INDEX auto_history ON change_proposals(project_id,tenant_id,approved_at) WHERE automatic;

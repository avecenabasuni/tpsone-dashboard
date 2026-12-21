-- The stage set and commercial status are coupled by projects::stages.
-- A monotonic counter also catches A -> B -> A while a review is pending.
ALTER TABLE projects ADD COLUMN revision bigint NOT NULL DEFAULT 0,
                     ADD COLUMN funnel_revision bigint NOT NULL DEFAULT 0;
CREATE FUNCTION radar_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  IF (NEW.funnel_status, NEW.current_stage) IS DISTINCT FROM (OLD.funnel_status, OLD.current_stage)
     OR NEW.funnel_revision <> OLD.funnel_revision THEN
    NEW.funnel_revision := OLD.funnel_revision + 1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER project_revision BEFORE UPDATE ON projects
FOR EACH ROW EXECUTE FUNCTION radar_revision();
CREATE FUNCTION radar_stage_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE projects SET funnel_revision=funnel_revision+1 WHERE id=coalesce(NEW.project_id, OLD.project_id);
  RETURN NULL;
END $$;
CREATE TRIGGER stage_revision AFTER INSERT OR UPDATE OR DELETE ON project_stages
FOR EACH ROW EXECUTE FUNCTION radar_stage_revision();

CREATE FUNCTION radar_baseline(p projects) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('revision',p.revision,'funnel_revision',p.funnel_revision,
   'funnel_status',p.funnel_status,'current_stage',p.current_stage,
   'stages',ARRAY(SELECT stage FROM project_stages WHERE project_id=p.id ORDER BY stage))
$$;
ALTER TABLE import_candidates ADD COLUMN baseline jsonb, ADD COLUMN source_excerpt text,
  ADD COLUMN review_version bigint NOT NULL DEFAULT 1;
CREATE FUNCTION radar_review_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.review_version := OLD.review_version + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER candidate_version BEFORE UPDATE OF fields_json,match_id,target,status ON import_candidates
FOR EACH ROW EXECUTE FUNCTION radar_review_version();
CREATE FUNCTION radar_candidate_baseline() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.baseline := (SELECT radar_baseline(p) FROM projects p
     WHERE NEW.match_kind='project' AND p.id=NEW.match_id AND p.deleted_at IS NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER candidate_baseline BEFORE INSERT ON import_candidates
FOR EACH ROW EXECUTE FUNCTION radar_candidate_baseline();

CREATE TABLE integration_connections (
  tenant_id text REFERENCES tenants(id), provider text NOT NULL DEFAULT 'whatsapp',
  status text NOT NULL CHECK(status IN ('enabled','disabled','disconnected')),
  last_event_at bigint, last_error text, gap_since bigint,
  gateway_state text, gateway_at bigint,
  PRIMARY KEY(tenant_id,provider)
);
CREATE TABLE project_sources (
  tenant_id text NOT NULL, provider text NOT NULL DEFAULT 'whatsapp',
  group_id text NOT NULL, project_id text NOT NULL REFERENCES projects(id),
  account_scope text NOT NULL, enabled boolean NOT NULL DEFAULT true, approved_by text NOT NULL REFERENCES personnel(id),
  approved_at bigint NOT NULL,
  PRIMARY KEY(provider,group_id),
  FOREIGN KEY(tenant_id,provider) REFERENCES integration_connections(tenant_id,provider)
);
-- Personal imports have a private reviewer. Only approved operational records are shared.
CREATE TABLE source_events (
  id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants(id),
  project_id text NOT NULL REFERENCES projects(id), owner_id text REFERENCES personnel(id),
  source text NOT NULL CHECK(source IN ('gmail','calendar','whatsapp','manual')),
  conversation text NOT NULL, external_id text NOT NULL, revision bigint NOT NULL,
  sender text, body text, occurred_at bigint NOT NULL, ingested_at bigint NOT NULL,
  baseline jsonb NOT NULL, state text NOT NULL CHECK(state IN
    ('queued','processing','processed','failed','superseded','deleted','expired')),
  attempts int NOT NULL DEFAULT 0, available_at bigint NOT NULL, lease text,
  UNIQUE(tenant_id,source,conversation,external_id,revision)
);
CREATE UNIQUE INDEX current_event ON source_events(tenant_id,source,conversation,external_id)
  WHERE state <> 'superseded';
CREATE INDEX pending_events ON source_events(available_at) WHERE state IN ('queued','processing');
CREATE INDEX event_retention ON source_events(ingested_at) WHERE body IS NOT NULL;
CREATE TABLE change_proposals (
  id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants(id),
  project_id text NOT NULL REFERENCES projects(id), owner_id text REFERENCES personnel(id),
  source text NOT NULL, baseline jsonb NOT NULL, extraction jsonb, draft jsonb NOT NULL,
  version bigint NOT NULL DEFAULT 1, reason text, result_id text,
  created_at bigint NOT NULL, updated_at bigint NOT NULL,
  status text NOT NULL CHECK(status IN ('pending','applied','noop','rejected','dismissed','conflict'))
);
CREATE INDEX proposals_by_project ON change_proposals(tenant_id,project_id,created_at DESC);
CREATE TABLE proposal_evidence (
  proposal_id text REFERENCES change_proposals(id) ON DELETE CASCADE,
  event_id text REFERENCES source_events(id), PRIMARY KEY(proposal_id,event_id)
);
CREATE INDEX evidence_event ON proposal_evidence(event_id);
CREATE TABLE project_records (
  id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants(id),
  project_id text NOT NULL REFERENCES projects(id),
  kind text NOT NULL CHECK(kind IN ('action','blocker','update','decision','dependency','milestone','resolution')),
  summary text NOT NULL, assignee text, deadline text, source text NOT NULL,
  status text NOT NULL CHECK(status IN ('open','resolved','accepted')),
  version bigint NOT NULL DEFAULT 1, created_at bigint NOT NULL, updated_at bigint NOT NULL
);
CREATE INDEX records_by_project ON project_records(tenant_id,project_id,updated_at DESC);
CREATE FUNCTION radar_text(s text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT lower(regexp_replace(btrim(s),'[[:space:]]+',' ','g'))
$$;
CREATE UNIQUE INDEX open_work_identity ON project_records
 (tenant_id,project_id,kind,radar_text(summary),coalesce(radar_text(assignee),''),coalesce(deadline,''))
 WHERE status='open';

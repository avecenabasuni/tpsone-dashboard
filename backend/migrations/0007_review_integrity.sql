-- Preserve committed rows. Existing projects without a trustworthy decision time
-- conservatively use their last write until the next funnel decision.
ALTER TABLE projects ADD COLUMN decision_at bigint NOT NULL DEFAULT 0;
UPDATE projects SET decision_at=updated_at WHERE funnel_revision>0 OR funnel_status<>'above_funnel';
CREATE OR REPLACE FUNCTION radar_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  IF (NEW.customer_id,NEW.funnel_status,NEW.current_stage,NEW.funnel_revision)
     IS DISTINCT FROM (OLD.customer_id,OLD.funnel_status,OLD.current_stage,OLD.funnel_revision) THEN
    NEW.funnel_revision := OLD.funnel_revision + 1;
    NEW.decision_at := greatest(OLD.decision_at,floor(extract(epoch FROM clock_timestamp())*1000)::bigint);
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION radar_baseline(p projects) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('revision',p.revision,'funnel_revision',p.funnel_revision,
   'customer_id',p.customer_id,'decision_at',p.decision_at,
   'funnel_status',p.funnel_status,'current_stage',p.current_stage,
   'stages',ARRAY(SELECT stage FROM project_stages WHERE project_id=p.id ORDER BY stage))
$$;

ALTER TABLE import_candidates ADD COLUMN association_revision bigint NOT NULL DEFAULT 1,
 ADD COLUMN conflict_code text, ADD COLUMN reviewed_revision bigint;
ALTER TABLE source_events ADD COLUMN candidate_id text REFERENCES import_candidates(id),
 ADD COLUMN association_revision bigint;
ALTER TABLE change_proposals ADD COLUMN conflict_code text, ADD COLUMN related jsonb,
 ADD COLUMN reconciliation boolean NOT NULL DEFAULT false,
 ADD COLUMN reviewed_revision bigint, ADD COLUMN approved_at bigint, ADD COLUMN related_owner text REFERENCES personnel(id);
UPDATE change_proposals SET approved_at=updated_at WHERE status IN ('applied','noop');
UPDATE source_events e SET candidate_id=c.id,association_revision=1
 FROM import_candidates c WHERE c.personnel_id=e.owner_id AND c.source_kind=e.source AND c.source_id=e.external_id;
CREATE INDEX event_candidate ON source_events(candidate_id,association_revision);
CREATE INDEX proposal_result ON change_proposals(result_id);
-- A stale association is terminal. Never move its business result or reuse its lease.
CREATE FUNCTION radar_detach_candidate(k text, rev bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 UPDATE source_events SET state='superseded',lease=NULL
 WHERE candidate_id=k AND association_revision=rev AND state<>'superseded';
 UPDATE change_proposals SET version=version+1,
    status=CASE WHEN status IN ('pending','conflict') THEN 'dismissed' ELSE status END,
    reconciliation=status IN ('applied','noop'), conflict_code='association_changed',
    reason='Tujuan sumber berubah. Periksa kembali hasil yang sudah diterapkan.',
    updated_at=floor(extract(epoch FROM clock_timestamp())*1000)::bigint
 WHERE status IN ('pending','conflict','applied','noop') AND id IN
 (SELECT pe.proposal_id FROM proposal_evidence pe JOIN source_events e ON e.id=pe.event_id
  WHERE e.candidate_id=k AND e.association_revision=rev);
END $$;
-- Fail closed for ambiguous legacy matches, including P -> Q -> P before migration.
DO $$
DECLARE k text;
BEGIN
 FOR k IN SELECT DISTINCT c.id FROM import_candidates c JOIN source_events e ON c.id=e.candidate_id
   WHERE c.match_kind IS DISTINCT FROM 'project' OR c.match_id IS DISTINCT FROM e.project_id
      OR c.status='skipped' OR c.target NOT IN ('project','activity')
      OR (SELECT count(*) FROM source_events s WHERE s.candidate_id=c.id AND s.state<>'superseded')>1
 LOOP
   PERFORM radar_detach_candidate(k,1);
   UPDATE import_candidates SET association_revision=2 WHERE id=k;
 END LOOP;
END $$;
CREATE UNIQUE INDEX current_google_association ON source_events(candidate_id)
 WHERE candidate_id IS NOT NULL AND state<>'superseded';

CREATE FUNCTION radar_association() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.match_kind,NEW.match_id,NEW.target,NEW.status='skipped')
    IS DISTINCT FROM (OLD.match_kind,OLD.match_id,OLD.target,OLD.status='skipped') THEN
   NEW.association_revision := OLD.association_revision+1;
   NEW.reviewed_revision := NULL;
   PERFORM radar_detach_candidate(OLD.id,OLD.association_revision);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER candidate_association BEFORE UPDATE OF match_kind,match_id,target,status ON import_candidates
 FOR EACH ROW EXECUTE FUNCTION radar_association();
-- Event revisions are immutable evidence. Activities may have multiple citations,
-- and a reviewer can explicitly authorize multiple activities from a citation.
ALTER TABLE activities ADD COLUMN review_revision bigint NOT NULL DEFAULT 1;
CREATE TABLE activity_evidence(
 activity_id text REFERENCES activities(id) ON DELETE CASCADE,
 event_id text REFERENCES source_events(id), PRIMARY KEY(activity_id,event_id));
CREATE INDEX activity_event ON activity_evidence(event_id);
INSERT INTO activity_evidence SELECT DISTINCT a.id,pe.event_id FROM activities a
 JOIN change_proposals c ON c.result_id=a.id JOIN proposal_evidence pe ON pe.proposal_id=c.id
 WHERE c.draft->>'kind'='activity' AND c.status IN ('applied','noop');
CREATE TABLE activity_aliases(
 activity_id text REFERENCES activities(id) ON DELETE CASCADE,
 day text NOT NULL, summary text NOT NULL);
CREATE INDEX activity_alias_by_id ON activity_aliases(activity_id);
CREATE FUNCTION radar_activity_alias() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.summary,NEW.date) IS DISTINCT FROM (OLD.summary,OLD.date) THEN
   INSERT INTO activity_aliases VALUES(OLD.id,OLD.date,radar_text(OLD.summary));
 END IF;
 NEW.review_revision:=OLD.review_revision+1;
 RETURN NEW;
END $$;
CREATE TRIGGER activity_alias BEFORE UPDATE ON activities FOR EACH ROW EXECUTE FUNCTION radar_activity_alias();
INSERT INTO activity_aliases SELECT a.id,c.draft->>'value',radar_text(c.draft->>'summary')
 FROM activities a JOIN change_proposals c ON c.result_id=a.id
 WHERE c.draft->>'kind'='activity' AND c.draft->>'value' IS NOT NULL;
-- Two genuine requests can have the same display fields. Project locks and
-- versioned review decisions protect creation instead of mutable-field uniqueness.
DROP INDEX open_work_identity;
CREATE INDEX work_status ON project_records(tenant_id,project_id,kind,status);
CREATE TABLE work_aliases(record_id text REFERENCES project_records(id), summary text NOT NULL);
CREATE INDEX work_alias_by_id ON work_aliases(record_id);
CREATE FUNCTION radar_work_alias() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.summary IS DISTINCT FROM OLD.summary THEN
   INSERT INTO work_aliases VALUES(OLD.id,radar_text(OLD.summary));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER work_alias BEFORE UPDATE OF summary ON project_records FOR EACH ROW EXECUTE FUNCTION radar_work_alias();
-- Conservative lexical candidates only. Never merge on this predicate alone.
CREATE FUNCTION radar_similar(a text,b text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 WITH x AS (SELECT DISTINCT unnest(string_to_array(radar_text(a),' ')) w),
      y AS (SELECT DISTINCT unnest(string_to_array(radar_text(b),' ')) w)
 SELECT radar_text(a)=radar_text(b) OR
   (SELECT count(*) FROM x JOIN y USING(w)) >= greatest(2,0.6*greatest((SELECT count(*) FROM x),(SELECT count(*) FROM y)))
$$;

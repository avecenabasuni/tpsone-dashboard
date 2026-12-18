-- Run manually in the disposable Compose database only. No login endpoint or fixed token.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() <> 'radar' OR current_user <> 'radar' THEN RAISE EXCEPTION 'Expected Compose database'; END IF; END $$;
INSERT INTO "user"(id,name,email,email_verified) VALUES ('demo-local','Local Staff','staff@example.invalid',true) ON CONFLICT(id) DO NOTHING;
INSERT INTO personnel(id,email,full_name,short_name,role,user_id) VALUES ('demo-local','staff@example.invalid','Local Staff','Local','staff','demo-local') ON CONFLICT(id) DO NOTHING;
INSERT INTO tenant_members(tenant_id,personnel_id,created_at,updated_at) VALUES ('tnt_tps1','demo-local',0,0) ON CONFLICT DO NOTHING;
-- Scope metadata allows the original UI to render. This is not a usable Google grant.
INSERT INTO account(id,user_id,account_id,provider_id,scope,refresh_token,updated_at)
 VALUES ('demo-local','demo-local','demo-local','google','https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.readonly','fixture-only',0) ON CONFLICT(id) DO NOTHING;
INSERT INTO session(id,user_id,token,expires_at,updated_at)
 SELECT gen_random_uuid()::text,'demo-local',gen_random_uuid()::text||gen_random_uuid()::text,(extract(epoch from now())*1000)::bigint+3600000,0
 WHERE EXISTS (SELECT FROM personnel WHERE id='demo-local' AND role='staff' AND user_id='demo-local' AND email='staff@example.invalid') RETURNING token;
COMMIT;

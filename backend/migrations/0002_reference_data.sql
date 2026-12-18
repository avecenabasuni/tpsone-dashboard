-- Reference rows remaining after D1 migration 0030.
-- The temporary usd_idr_rate setting was removed in 0019.

INSERT INTO sales_divisions (id, code, name, active)
VALUES
    ('div_eri', 'ERI', 'ERI', true),
    ('div_ci', 'CI', 'CI', true),
    ('div_fsi', 'FSI', 'FSI', true),
    ('div_isd', 'ISD', 'ISD', true),
    ('div_cme', 'CME', 'CME', true)
ON CONFLICT DO NOTHING;

INSERT INTO app_settings (key, value_json, updated_at, updated_by)
VALUES
    ('ai_daily_limit', '50', 1735689600000, NULL),
    ('ai_zdr_only', 'false', 1735689600000, NULL),
    ('stale_days', '14', 1735689600000, NULL),
    ('poc_warn_days', '30', 1735689600000, NULL)
ON CONFLICT DO NOTHING;

INSERT INTO activity_types (id, name, normalized_name, created_by, created_at)
VALUES
    ('extra_miles', 'Extra Miles', 'extra miles', NULL, 1793923200000),
    ('out_of_scope', 'Out of Scope', 'out of scope', NULL, 1793923200000),
    ('meeting', 'Meeting', 'meeting', NULL, 1793923200000),
    ('presentation', 'Presentation', 'presentation', NULL, 1793923200000),
    ('demo', 'Demo', 'demo', NULL, 1793923200000),
    ('poc', 'POC', 'poc', NULL, 1793923200000),
    ('email', 'Email', 'email', NULL, 1793923200000),
    ('call', 'Call', 'call', NULL, 1793923200000),
    ('other', 'Lainnya', 'lainnya', NULL, 1793923200000)
ON CONFLICT DO NOTHING;

INSERT INTO tenants (id, name, status, archived_at, created_by, created_at, updated_at, division)
VALUES
    ('tnt_tps1', 'TPS 1', 'active', NULL, NULL, 1795737600000, 1795737600000, 'tps')
ON CONFLICT DO NOTHING;

-- Optional, for an empty installation after the SQLx migrations.
-- Grants the original administrator and manager access. Skip when importing D1.
-- The administrator role reflects the change in migration 0020.
BEGIN;

INSERT INTO personnel (id, email, full_name, short_name, title, role, is_admin, active, user_id, created_at, updated_at, supervisor_id)
VALUES
    ('psn_rizki_soeharto', 'rizki.soeharto@berca.co.id', 'Rizki Roihan Soeharto', 'Rizki', NULL, 'admin', true, true, NULL, 1735689600000, 1735689600000, NULL),
    ('psn_rizki_ardiansyah', 'rizki.ardiansyah@berca.co.id', 'Rizki Ardiansyah', 'Ardi', NULL, 'manager', false, true, NULL, 1735689600000, 1735689600000, NULL)
ON CONFLICT DO NOTHING;

INSERT INTO tenant_members (tenant_id, personnel_id, is_tenant_admin, active, created_at, updated_at)
SELECT 'tnt_tps1', id, false, active, 1795737600000, 1795737600000
FROM personnel
WHERE (id, email) IN (
    ('psn_rizki_soeharto', 'rizki.soeharto@berca.co.id'),
    ('psn_rizki_ardiansyah', 'rizki.ardiansyah@berca.co.id')
)
ON CONFLICT DO NOTHING;

COMMIT;

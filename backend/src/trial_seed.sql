-- Run once in the trial bootstrap transaction, after creating the administrator.
DO $trial$
DECLARE
    admin_id text;
    today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
    at_ms bigint := floor(extract(epoch FROM now()) * 1000)::bigint;
    day_ms constant bigint := 86400000;
BEGIN
    SELECT id INTO STRICT admin_id FROM personnel WHERE email = 'admin@trial.invalid';

    INSERT INTO tenants (id, name, division, created_by, created_at, updated_at)
    VALUES ('trial_ps1', 'PS 1', 'ps', admin_id, at_ms, at_ms);

    -- Only active staff can be assigned as PICs. Neither needs a login.
    INSERT INTO personnel (id, email, full_name, short_name, role) VALUES
        ('trial_tps', 'tps@trial.invalid', 'Nara Pradana', 'Nara', 'staff'),
        ('trial_ps', 'ps@trial.invalid', 'Ayu Lestari', 'Ayu', 'staff');
    INSERT INTO tenant_members (tenant_id, personnel_id, created_at, updated_at) VALUES
        ('tnt_tps1', 'trial_tps', at_ms, at_ms),
        ('trial_ps1', 'trial_ps', at_ms, at_ms);

    -- Pairing uses matching product names across the two teams' catalogs.
    INSERT INTO products (id, tenant_id, name, color) VALUES
        ('trial_tps_lensa', 'tnt_tps1', 'Lensa Awan', '#0369a1'),
        ('trial_ps_lensa', 'trial_ps1', 'Lensa Awan', '#0369a1'),
        ('trial_tps_sandi', 'tnt_tps1', 'Sandi Gerbang', '#047857'),
        ('trial_ps_sandi', 'trial_ps1', 'Sandi Gerbang', '#047857');
    INSERT INTO personnel_products (personnel_id, product_id, tenant_id)
    SELECT m.personnel_id, p.id, p.tenant_id
    FROM products p JOIN tenant_members m ON m.tenant_id = p.tenant_id
    WHERE m.personnel_id IN ('trial_tps', 'trial_ps');

    INSERT INTO customers (id, name, normalized_name, created_by, created_at, updated_at) VALUES
        ('trial_ritel', 'PT Ritel Langit Jingga', 'ritel langit jingga', admin_id, at_ms, at_ms),
        ('trial_kargo', 'PT Kargo Laut Ungu', 'kargo laut ungu', admin_id, at_ms, at_ms);
    INSERT INTO sales_people (id, name, normalized_name, division_id, created_by, created_at, updated_at)
    VALUES ('trial_sales', 'Bayu Kirana', 'bayu kirana', 'div_ci', admin_id, at_ms, at_ms);

    INSERT INTO projects (
        id, project_name, tenant_id, customer_id, owner_id, sales_person_id, sales_division_id,
        deal_type, deal_value, target_close_month, current_stage, funnel_status,
        bant_budget, bant_authority, bant_need, bant_timeline, created_by, created_at, updated_at
    ) VALUES
        ('trial_store', 'Pemantauan aplikasi kasir', 'tnt_tps1', 'trial_ritel', 'trial_tps',
         'trial_sales', 'div_ci', 'new', 240000000, to_char(today + 28, 'YYYY-MM'),
         'assessment', 'in_funnel', 25, 0, 25, 25, admin_id, at_ms - 3 * day_ms, at_ms),
        ('trial_access', 'Akses aman untuk mitra logistik', 'tnt_tps1', 'trial_kargo', 'trial_tps',
         'trial_sales', 'div_ci', 'new', 125000000, to_char(today + 60, 'YYYY-MM'),
         'presentation', 'above_funnel', 0, 0, 25, 0, admin_id, at_ms - day_ms, at_ms - day_ms);

    -- The project trigger already inserts the originating TPS membership.
    INSERT INTO project_divisions (project_id, tenant_id, owner_id, joined_by, joined_at)
    SELECT id, 'trial_ps1', 'trial_ps', admin_id, created_at
    FROM projects WHERE id IN ('trial_store', 'trial_access');
    INSERT INTO project_products (project_id, tenant_id, product_id) VALUES
        ('trial_store', 'tnt_tps1', 'trial_tps_lensa'),
        ('trial_access', 'tnt_tps1', 'trial_tps_sandi');
    INSERT INTO project_stages (id, project_id, tenant_id, stage, date, created_by, created_at) VALUES
        ('trial_intro', 'trial_store', 'tnt_tps1', 'presentation', (today - 3)::text, 'trial_tps', at_ms - 3 * day_ms),
        ('trial_assess', 'trial_store', 'tnt_tps1', 'assessment', today::text, 'trial_tps', at_ms),
        ('trial_pitch', 'trial_access', 'tnt_tps1', 'presentation', (today - 1)::text, 'trial_tps', at_ms - day_ms);

    INSERT INTO activities (
        id, project_id, tenant_id, personnel_id, type, date, summary, source, created_by, created_at, updated_at
    ) VALUES
        ('trial_budget', 'trial_store', 'trial_ps1', 'trial_ps', 'call', (today - 2)::text,
         'Mengonfirmasi anggaran untuk pemantauan aplikasi kasir di 12 gerai.',
         'manual', 'trial_ps', at_ms - 2 * day_ms, at_ms - 2 * day_ms),
        ('trial_partner', 'trial_access', 'tnt_tps1', 'trial_tps', 'presentation', (today - 1)::text,
         'Menjelaskan cara membatasi akses mitra ke data pengiriman sesuai wilayah.',
         'manual', 'trial_tps', at_ms - day_ms, at_ms - day_ms),
        ('trial_review', 'trial_store', 'tnt_tps1', 'trial_tps', 'meeting', today::text,
         'Meninjau log transaksi bersama tim operasional dan memilih dua gerai untuk uji coba.',
         'manual', 'trial_tps', at_ms, at_ms);
END;
$trial$;

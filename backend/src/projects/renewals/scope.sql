-- $1 selected tenants, $2 personnel scope, $3 editable owners, $4 admin,
-- $5 optional service id. The list also binds filters, limit and offset. Reports bind a year.
WITH people AS MATERIALIZED (SELECT radar_people($2) AS id),
deals AS (
    SELECT d.project_id FROM project_divisions d
    WHERE d.tenant_id=ANY($1) AND d.owner_id IN (SELECT id FROM people)
), scoped AS (
    SELECT r.*, c.name AS customer, product.name AS product, ps.full_name AS owner,
           product.color AS product_color, product.active AS product_active,
           sp.name AS sales, sp.division_id AS sales_division_id, src.project_name,
           src.sales_division_id AS project_division_id, src.distributor, rights.commercial,
           rights.commercial AND ($4 OR r.ps_id=ANY($3)) AS can_edit,
           technical.visible AS see_manual_tps,
           r.source_id IN (SELECT project_id FROM deals) AS see_source,
           r.successor_id IN (SELECT project_id FROM deals) AS see_deal
    FROM renewal_register r
    JOIN customers c ON c.id=r.customer_id
    JOIN products product ON product.id=r.product_id
    JOIN personnel ps ON ps.id=r.ps_id
    LEFT JOIN sales_people sp ON sp.id=r.sales_id
    LEFT JOIN projects src ON src.id=r.source_id AND src.deleted_at IS NULL
    CROSS JOIN LATERAL (SELECT r.tenant_id=ANY($1) AND r.ps_id IN (SELECT id FROM people) AS commercial) rights
    CROSS JOIN LATERAL (SELECT r.source_id IS NULL AND EXISTS (
            SELECT FROM renewal_services rs
            JOIN tenant_members m ON m.tenant_id=rs.technical_team_id AND m.personnel_id=rs.technical_owner_id
            JOIN personnel u ON u.id=m.personnel_id JOIN tenants t ON t.id=m.tenant_id
            WHERE rs.id=r.id AND m.tenant_id=ANY($1) AND m.personnel_id IN (SELECT id FROM people)
            AND m.active AND u.active AND t.division='tps' AND t.status='active') AS visible) technical
    WHERE ($5::text IS NULL OR r.id=$5)
      AND (rights.commercial OR technical.visible OR r.source_id IN (SELECT project_id FROM deals)
        OR (r.marketing_team_id=ANY($1) AND r.marketing_owner_id IN (SELECT id FROM people)
            AND EXISTS (SELECT FROM tenant_members m JOIN personnel u ON u.id=m.personnel_id
                JOIN tenants t ON t.id=m.tenant_id
                WHERE m.tenant_id=r.marketing_team_id AND m.personnel_id=r.marketing_owner_id
                AND m.active AND u.active AND t.division='marketing' AND t.status='active')))
)

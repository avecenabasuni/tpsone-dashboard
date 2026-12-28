-- Only staff of the opposite division assigned to every brand on this deal.
-- Do not expose an entire team roster or grant access to other deals.
WITH brands AS (
  SELECT DISTINCT radar_product_key(name) AS brand
  FROM products WHERE tenant_id=$1 AND id=ANY($2) AND active
)
SELECT jsonb_build_object('tenant_id',t.id,'tenant_name',t.name,'division',t.division,
    'owner_id',u.id,'full_name',u.full_name)
FROM tenants origin
JOIN tenants t ON (origin.division,t.division) IN (('tps','ps'),('ps','tps'))
JOIN tenant_members m ON m.tenant_id=t.id AND m.active
JOIN personnel u ON u.id=m.personnel_id AND u.active AND u.role='staff' AND u.id<>$3
JOIN personnel_products pp ON pp.personnel_id=u.id AND pp.tenant_id=t.id
JOIN products r ON r.id=pp.product_id AND r.tenant_id=t.id AND r.active
JOIN brands b ON b.brand=radar_product_key(r.name)
WHERE origin.id=$1 AND origin.status='active' AND t.status='active'
  AND (SELECT count(*) FROM products WHERE tenant_id=$1 AND id=ANY($2) AND active)=cardinality($2)
GROUP BY t.id,u.id
HAVING count(DISTINCT b.brand)=(SELECT count(*) FROM brands)
ORDER BY u.full_name,t.name,u.id,t.id

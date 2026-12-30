, visible AS MATERIALIZED (
    SELECT s.*, NOT stopped AND today BETWEEN coalesce(starts_on,today) AND ends_on AS active,
        NOT stopped AND ends_on BETWEEN today AND today+90 AS upcoming,
        (next_end IS NOT NULL OR seq>1) AS renewed
    FROM scoped s
), filtered AS (
    SELECT * FROM visible
    WHERE ($6::jsonb->>'kind' IS NULL OR kind=$6->>'kind')
      AND ($6->>'owner_id' IS NULL OR ps_id=$6->>'owner_id')
      AND ($6->>'customer_id' IS NULL OR (commercial AND customer_id=$6->>'customer_id'))
      AND ($6->>'project_id' IS NULL OR (see_source AND source_id=$6->>'project_id')
           OR (see_deal AND successor_id=$6->>'project_id'))
      AND ($6->>'month' IS NULL OR to_char(ends_on,'YYYY-MM')=$6->>'month')
      AND ($6->>'status' IS NULL OR CASE $6->>'status'
           WHEN 'active' THEN active WHEN 'upcoming' THEN upcoming WHEN 'renewed' THEN renewed
           WHEN 'expired' THEN ends_on<today AND NOT stopped ELSE status=$6->>'status' END)
      AND ($6->>'q' IS NULL OR strpos(lower(concat_ws(' ',customer,product,owner,
          CASE WHEN see_source THEN project_name END,
          CASE WHEN commercial THEN contract_number END)),lower(trim($6->>'q')))>0)
), page AS (
    SELECT *, CASE WHEN $6::jsonb->>'sort' = 'latest' THEN ends_on END AS latest_end
    FROM filtered ORDER BY latest_end DESC,ends_on,id LIMIT $7 OFFSET $8
)
SELECT jsonb_build_object(
    'total',(SELECT count(*) FROM filtered),
    'owners',(SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY name,id),'[]')
        FROM (SELECT DISTINCT ps_id AS id,owner AS name FROM visible) o),
    'summary',(SELECT jsonb_build_object(
        'active',count(*) FILTER(WHERE active),'upcoming',count(*) FILTER(WHERE upcoming),
        'in_progress',count(*) FILTER(WHERE status='in_progress'),
        'renewed',count(*) FILTER(WHERE renewed),
        'amounts',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY currency,kind),'[]') FROM (
            SELECT currency,kind,sum(amount) AS amount,count(*) FILTER(WHERE amount IS NULL) AS unknown
            FROM visible WHERE commercial AND active GROUP BY currency,kind
        ) t)) FROM visible),
    'items',coalesce(jsonb_agg(jsonb_build_object(
        'id',p.id,'customer',p.customer,'product',p.product,'kind',p.kind,
        'product_color',p.product_color,'product_active',p.product_active,'updated_at',last_event.happened_at,
        'owner',p.owner,'owner_id',p.ps_id,'starts_on',p.starts_on,'ends_on',p.ends_on,
        'next_reminder',CASE WHEN p.status='pending' THEN
            least(
                (SELECT min(p.ends_on-n) FROM unnest(radar_renewal_days()) n
                    WHERE p.ends_on-n>p.today AND
                    (p.commercial OR ((p.see_source OR p.see_manual_tps) AND n<=90) OR n<=60)),
                (SELECT p.today + CASE WHEN EXISTS (
                    SELECT FROM job_runs j WHERE j.job='reminders' AND j.run_key=p.today::text AND j.state='done'
                ) THEN 1 ELSE 0 END
                WHERE EXISTS (
                    SELECT FROM renewal_alerts a
                    WHERE a.service_id=p.id AND a.tenant_id=ANY($1) AND a.personnel_id IN (SELECT id FROM people)
                      AND NOT EXISTS (SELECT FROM reminders current_alert
                          WHERE current_alert.kind='contract' AND current_alert.subject=a.service_id
                            AND current_alert.personnel_id=a.personnel_id AND current_alert.milestone=a.milestone
                            AND current_alert.resolved_at IS NULL)
                ))
            ) END,
        'active',p.active,'upcoming',p.upcoming,'renewed',p.renewed,'status',p.status,
        'next_start',p.next_start,'next_end',p.next_end,'can_edit',p.can_edit)
    || CASE WHEN p.see_source THEN jsonb_build_object('source_id',p.source_id,'project_name',p.project_name)
        ELSE '{}' END
    || CASE WHEN p.see_source OR p.see_manual_tps OR (p.commercial AND p.source_id IS NULL) THEN jsonb_build_object(
        'technical_team_id',CASE WHEN p.source_id IS NULL THEN service.technical_team_id ELSE technical.tenant_id END,
        'technical_owner_id',tech_owner.id,'technical_owner',tech_owner.full_name) ELSE '{}' END
    || CASE WHEN p.see_deal THEN jsonb_build_object('successor_id',p.successor_id,'funnel_status',p.funnel_status,
        'target_close_month',successor.target_close_month) ELSE '{}' END
    || CASE WHEN p.commercial THEN jsonb_build_object(
        'tenant_id',p.tenant_id,'customer_id',p.customer_id,'product_id',p.product_id,
        'team',team.name,'sales_division',sd.code,'distributor',CASE WHEN p.see_source THEN p.distributor END,
        'revision',p.revision,'seq',p.seq,'contract_number',p.contract_number,
        'sales_person_id',p.sales_id,'sales_person',p.sales,'amount',p.amount,'currency',p.currency,
        'next_amount',p.next_amount,'next_currency',p.next_currency,
        'marketing_team_id',p.marketing_team_id,'marketing_owner_id',p.marketing_owner_id,
        'has_candidates',candidates.items IS NOT NULL,
        'quotation_sent_on',CASE WHEN p.see_deal THEN p.sent_on END)
        ELSE '{}' END
    || CASE WHEN $5 IS NOT NULL AND p.commercial THEN jsonb_build_object(
        'notes',service.notes,
        'marketing_owner',(SELECT full_name FROM personnel WHERE id=p.marketing_owner_id),
        'marketing_options',CASE WHEN p.can_edit THEN (SELECT coalesce(jsonb_agg(
            jsonb_build_object('owner_id',u.id,'team_id',t.id,'name',u.full_name,'team',t.name)
            ORDER BY u.full_name,t.name,u.id),'[]')
            FROM tenant_members m JOIN personnel u ON u.id=m.personnel_id
            JOIN tenants t ON t.id=m.tenant_id
            WHERE m.active AND u.active AND u.role='staff' AND t.division='marketing' AND t.status='active') END,
        'reminders',(SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id',log.id,'at',log.happened_at,'escalation',log.escalation,
            'recipient',u.full_name,'days',split_part(log.milestone,':',1)::int,
            'ends_on',split_part(log.milestone,':',2)) ORDER BY log.happened_at DESC,log.id),'[]')
            FROM renewal_alert_log log JOIN personnel u ON u.id=log.recipient_id WHERE log.service_id=p.id),
        'periods',(SELECT jsonb_agg((to_jsonb(h)-ARRAY['service_id','source_id','successor_id','successor_full_value'])
            || jsonb_build_object('source_id',CASE WHEN h.source_id IN (SELECT project_id FROM deals) THEN h.source_id END)
            ORDER BY h.seq) FROM renewal_periods h WHERE h.service_id=p.id),
        'history',(SELECT jsonb_agg(jsonb_build_object('action',e.action,'at',e.happened_at,
            'actor',u.full_name,'actor_id',u.id,'revision',e.revision,'detail',e.detail-'project_id')
            ORDER BY e.revision DESC) FROM renewal_events e JOIN personnel u ON u.id=e.actor_id WHERE e.service_id=p.id),
        'candidates',coalesce(candidates.items,'[]'))
        ELSE '{}' END ORDER BY p.latest_end DESC,p.ends_on,p.id),'[]'))
FROM page p
JOIN renewal_services service ON service.id=p.id
LEFT JOIN LATERAL (
    SELECT d.tenant_id,d.owner_id FROM project_divisions d JOIN tenants t ON t.id=d.tenant_id
    WHERE p.see_source AND d.project_id=p.source_id AND t.division='tps'
    ORDER BY d.joined_at,d.tenant_id LIMIT 1
) technical ON true
LEFT JOIN personnel tech_owner ON tech_owner.id=CASE WHEN p.source_id IS NULL AND (p.commercial OR p.see_manual_tps)
    THEN service.technical_owner_id ELSE technical.owner_id END
JOIN tenants team ON team.id=p.tenant_id
LEFT JOIN sales_divisions sd ON sd.id=coalesce(CASE WHEN p.see_source THEN p.project_division_id END,p.sales_division_id)
LEFT JOIN projects successor ON successor.id=p.successor_id AND successor.deleted_at IS NULL
LEFT JOIN renewal_events last_event ON last_event.service_id=p.id AND last_event.revision=p.revision
LEFT JOIN LATERAL (
    SELECT jsonb_agg(to_jsonb(candidate)) AS items FROM (
            SELECT j.id,j.project_name,j.funnel_status,j.target_close_month,j.deal_currency,j.deal_value
            FROM projects j JOIN project_divisions d ON d.project_id=j.id
            WHERE p.commercial AND p.status='pending' AND j.deleted_at IS NULL AND NOT j.is_closed AND j.deal_type='renewal'
              AND j.customer_id=p.customer_id AND d.tenant_id=p.tenant_id AND d.owner_id=p.ps_id
              AND j.renewed_from IS NULL AND EXISTS (
                SELECT FROM project_products pp JOIN products b ON b.id=pp.product_id
                WHERE pp.project_id=j.id AND radar_product_key(b.name)=radar_product_key(p.product))
            ORDER BY j.updated_at DESC,j.id LIMIT CASE WHEN $5 IS NULL THEN 1 ELSE 20 END
    ) candidate
) candidates ON true

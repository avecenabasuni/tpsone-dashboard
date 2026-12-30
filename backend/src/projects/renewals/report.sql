-- One row per expiring period, including renewals whose successor has taken over.
-- Historical commercial data follows the same scope as the contract's history tab.
SELECT jsonb_build_object(
    'id',s.id,'customer',s.customer,'product',s.product,'kind',s.kind,
    'owner',s.owner,'owner_id',s.ps_id,'ends_on',h.ends_on,
    'status',CASE WHEN successor.seq IS NOT NULL THEN 'renewed'
                  WHEN h.seq=s.seq THEN s.status
                  WHEN s.stopped THEN 'stopped' ELSE 'pending' END
) || CASE WHEN s.commercial THEN jsonb_build_object(
    'currency',h.currency,'amount',h.amount,'contract_number',s.contract_number,
    'seq',h.seq,'quotation_sent_on',CASE WHEN h.successor_id IN (SELECT project_id FROM deals)
                                        THEN quote.sent_on END
) ELSE '{}' END
FROM scoped s
JOIN renewal_periods h ON h.service_id=s.id AND (s.commercial OR h.seq=s.seq)
LEFT JOIN renewal_periods successor ON successor.service_id=s.id AND successor.seq=h.seq+1
LEFT JOIN renewal_quotes quote ON quote.project_id=h.successor_id
WHERE h.ends_on>=make_date($6,1,1) AND h.ends_on<make_date($6+1,1,1)
ORDER BY h.ends_on,s.id,h.seq

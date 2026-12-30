-- Legacy projects have no confirmed service type. Leave their data and chains intact.
CREATE TABLE renewal_services (
    id text PRIMARY KEY,
    tenant_id text NOT NULL REFERENCES tenants(id),
    owner_id text NOT NULL REFERENCES personnel(id),
    customer_id text NOT NULL REFERENCES customers(id),
    sales_person_id text REFERENCES sales_people(id),
    product_id text NOT NULL REFERENCES products(id),
    kind text NOT NULL CHECK (kind IN ('principal','jsl')),
    contract_number text,
    origin_id text REFERENCES projects(id),
    initial_end date NOT NULL,
    marketing_team_id text REFERENCES tenants(id),
    marketing_owner_id text REFERENCES personnel(id),
    stopped boolean NOT NULL DEFAULT false,
    revision bigint NOT NULL DEFAULT 1,
    CHECK ((marketing_team_id IS NULL) = (marketing_owner_id IS NULL))
);
CREATE UNIQUE INDEX renewal_identity ON renewal_services
    (tenant_id, customer_id, product_id, kind, lower(coalesce(contract_number,'')), initial_end);
CREATE UNIQUE INDEX renewal_origin ON renewal_services
    (origin_id, product_id, kind, lower(coalesce(contract_number,''))) WHERE origin_id IS NOT NULL;
CREATE INDEX renewal_owner ON renewal_services (tenant_id,owner_id);

-- A period points to at most one successor. Several services can point to the same deal.
CREATE TABLE renewal_periods (
    service_id text NOT NULL REFERENCES renewal_services(id),
    seq integer NOT NULL CHECK (seq > 0),
    starts_on date,
    ends_on date NOT NULL,
    amount bigint CHECK (amount BETWEEN 0 AND 9007199254740991),
    currency text NOT NULL CHECK (currency IN ('IDR','USD')),
    source_id text REFERENCES projects(id),
    successor_id text REFERENCES projects(id),
    successor_full_value boolean NOT NULL DEFAULT false,
    PRIMARY KEY (service_id,seq),
    UNIQUE (service_id,source_id),
    CHECK (starts_on IS NULL OR starts_on <= ends_on),
    CHECK (seq=1 OR (starts_on IS NOT NULL AND source_id IS NOT NULL)),
    CHECK (source_id IS DISTINCT FROM successor_id OR successor_id IS NULL)
);
CREATE INDEX renewal_source ON renewal_periods(source_id);
CREATE INDEX renewal_successor ON renewal_periods(successor_id) WHERE successor_id IS NOT NULL;

CREATE TABLE renewal_quotes (
    project_id text PRIMARY KEY REFERENCES projects(id),
    sent_on date NOT NULL,
    recorded_by text NOT NULL REFERENCES personnel(id)
);
CREATE TABLE renewal_events (
    service_id text NOT NULL REFERENCES renewal_services(id),
    revision bigint NOT NULL,
    actor_id text NOT NULL REFERENCES personnel(id),
    happened_at bigint NOT NULL,
    action text NOT NULL,
    detail jsonb NOT NULL,
    PRIMARY KEY(service_id,revision)
);

-- A future period takes over at midnight in Jakarta. During a gap keep the expired
-- period visible, including its successor. There can be only one pending period.
CREATE VIEW renewal_register AS
SELECT s.*, p.seq, p.starts_on, p.ends_on, p.amount, p.currency, p.source_id,
       p.successor_id, p.successor_full_value, n.ends_on AS next_end, n.starts_on AS next_start,
       n.amount AS next_amount, n.currency AS next_currency,
       coalesce(d.owner_id,s.owner_id) AS ps_id,
       coalesce(src.sales_person_id,s.sales_person_id) AS sales_id,
       deal.funnel_status, q.sent_on, clock.today,
       CASE WHEN s.stopped THEN 'stopped'
            WHEN n.seq IS NOT NULL THEN 'renewed'
            WHEN deal.funnel_status='won' THEN 'awaiting_date'
            WHEN deal.id IS NOT NULL AND NOT deal.is_closed THEN 'in_progress'
            ELSE 'pending' END AS status
FROM renewal_services s
CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today) clock
JOIN LATERAL (
    SELECT * FROM renewal_periods r WHERE r.service_id=s.id AND
        (r.seq=1 OR r.starts_on<=clock.today) ORDER BY r.seq DESC LIMIT 1
) p ON true
LEFT JOIN renewal_periods n ON n.service_id=s.id AND n.seq=p.seq+1
LEFT JOIN projects src ON src.id=p.source_id
LEFT JOIN project_divisions d ON d.project_id=p.source_id AND d.tenant_id=s.tenant_id
LEFT JOIN projects deal ON deal.id=p.successor_id AND deal.deleted_at IS NULL
LEFT JOIN renewal_quotes q ON q.project_id=deal.id;

-- A project-wide "create renewal" suggestion cannot choose the right service.
-- Keep ordinary licence alerts and all other reminder rules intact.
ALTER FUNCTION radar_due(text[]) RENAME TO radar_due_before_services;
CREATE FUNCTION radar_due(people text[])
RETURNS TABLE (personnel_id text, kind text, subject text, milestone text, state text, due text)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT r.* FROM radar_due_before_services(people) r
    WHERE r.kind <> 'renewal' OR NOT EXISTS (
        SELECT FROM renewal_periods p WHERE p.source_id=r.subject
    )
$$;

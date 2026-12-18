-- PostgreSQL baseline after D1 migrations 0000 through 0030.
-- Keep text IDs, JSON strings and calendar dates. Instants use Unix milliseconds.
-- Preserve the nullable tenant references introduced in 0018 for D1 imports.

-- Authentication

CREATE TABLE "user" (
    id text PRIMARY KEY,
    name text NOT NULL,
    email text NOT NULL,
    email_verified boolean NOT NULL DEFAULT false,
    image text,
    created_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    updated_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint)
);
CREATE UNIQUE INDEX user_email_unique ON "user" (email);

CREATE TABLE session (
    id text PRIMARY KEY,
    expires_at bigint NOT NULL,
    token text NOT NULL,
    created_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    updated_at bigint NOT NULL,
    ip_address text,
    user_agent text,
    user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX session_token_unique ON session (token);
CREATE INDEX "session_userId_idx" ON session (user_id);

CREATE TABLE account (
    id text PRIMARY KEY,
    account_id text NOT NULL,
    provider_id text NOT NULL,
    user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    access_token text,
    refresh_token text,
    id_token text,
    access_token_expires_at bigint,
    refresh_token_expires_at bigint,
    scope text,
    password text,
    created_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    updated_at bigint NOT NULL
);
CREATE INDEX "account_userId_idx" ON account (user_id);

CREATE TABLE verification (
    id text PRIMARY KEY,
    identifier text NOT NULL,
    value text NOT NULL,
    expires_at bigint NOT NULL,
    created_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    updated_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint)
);
CREATE INDEX verification_identifier_idx ON verification (identifier);

-- Personnel and tenants

CREATE TABLE personnel (
    id text PRIMARY KEY,
    email text NOT NULL,
    full_name text NOT NULL,
    short_name text NOT NULL,
    title text,
    role text NOT NULL,
    is_admin boolean NOT NULL DEFAULT false,
    active boolean NOT NULL DEFAULT true,
    user_id text REFERENCES "user"(id) ON DELETE SET NULL,
    created_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    updated_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    supervisor_id text REFERENCES personnel(id)
);
CREATE UNIQUE INDEX personnel_email_unique ON personnel (email);
CREATE INDEX personnel_supervisor_idx ON personnel (supervisor_id);

CREATE TABLE tenants (
    id text PRIMARY KEY,
    name text NOT NULL,
    status text NOT NULL DEFAULT 'active',
    archived_at bigint,
    created_by text REFERENCES personnel(id),
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    division text NOT NULL DEFAULT 'tps'
);
CREATE UNIQUE INDEX tenants_name_lower_uq ON tenants (lower(name));

CREATE TABLE tenant_members (
    tenant_id text NOT NULL REFERENCES tenants(id),
    personnel_id text NOT NULL REFERENCES personnel(id),
    is_tenant_admin boolean NOT NULL DEFAULT false,
    active boolean NOT NULL DEFAULT true,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    PRIMARY KEY (tenant_id, personnel_id)
);
CREATE INDEX tenant_members_personnel_idx ON tenant_members (personnel_id, active);
CREATE INDEX tenant_members_tenant_active_idx ON tenant_members (tenant_id, active);

CREATE TABLE personnel_tenant_selections (
    personnel_id text NOT NULL REFERENCES personnel(id),
    tenant_id text NOT NULL REFERENCES tenants(id),
    PRIMARY KEY (personnel_id, tenant_id)
);

-- Settings and audit log

CREATE TABLE app_settings (
    key text PRIMARY KEY,
    value_json text NOT NULL,
    updated_at bigint NOT NULL,
    updated_by text REFERENCES personnel(id)
);

CREATE TABLE ai_providers (
    id text PRIMARY KEY,
    name text NOT NULL,
    kind text NOT NULL,
    base_url text,
    api_key_sealed text NOT NULL,
    api_key_hint text NOT NULL,
    model text NOT NULL,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    updated_by text REFERENCES personnel(id)
);

CREATE TABLE audit_log (
    id text PRIMARY KEY,
    actor_personnel_id text NOT NULL REFERENCES personnel(id),
    source text NOT NULL,
    entity text NOT NULL,
    entity_id text NOT NULL,
    action text NOT NULL,
    changes_json text NOT NULL,
    at bigint NOT NULL,
    tenant_id text
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity, entity_id);
CREATE INDEX audit_log_tenant_at_idx ON audit_log (tenant_id, at);

-- Products and sales

CREATE TABLE sales_divisions (
    id text PRIMARY KEY,
    code text NOT NULL,
    name text NOT NULL,
    active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX sales_divisions_code_unique ON sales_divisions (code);

CREATE TABLE products (
    id text PRIMARY KEY,
    name text NOT NULL,
    color text NOT NULL DEFAULT '#64748b',
    active boolean NOT NULL DEFAULT true,
    created_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    updated_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    tenant_id text REFERENCES tenants(id)
);
CREATE UNIQUE INDEX products_tenant_name_lower_uq ON products (tenant_id, lower(name));

CREATE TABLE product_targets (
    id text PRIMARY KEY,
    product_key text NOT NULL,
    product_name text NOT NULL,
    year bigint NOT NULL,
    currency text NOT NULL,
    q1 bigint NOT NULL DEFAULT 0,
    q2 bigint NOT NULL DEFAULT 0,
    q3 bigint NOT NULL DEFAULT 0,
    q4 bigint NOT NULL DEFAULT 0,
    updated_at bigint NOT NULL,
    updated_by text REFERENCES personnel(id)
);
CREATE UNIQUE INDEX product_targets_key_year_currency_uq ON product_targets (product_key, year, currency);
CREATE INDEX product_targets_year_idx ON product_targets (year);

CREATE TABLE personnel_products (
    personnel_id text NOT NULL REFERENCES personnel(id),
    product_id text NOT NULL REFERENCES products(id),
    assigned_at bigint NOT NULL DEFAULT (floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint),
    tenant_id text REFERENCES tenants(id),
    PRIMARY KEY (personnel_id, product_id)
);
CREATE INDEX personnel_products_tenant_idx ON personnel_products (tenant_id, personnel_id);

CREATE TABLE customers (
    id text PRIMARY KEY,
    name text NOT NULL,
    normalized_name text NOT NULL,
    created_by text NOT NULL REFERENCES personnel(id),
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL
);
CREATE UNIQUE INDEX customers_normalized_name_unique ON customers (normalized_name);

CREATE TABLE sales_people (
    id text PRIMARY KEY,
    name text NOT NULL,
    normalized_name text NOT NULL,
    division_id text NOT NULL REFERENCES sales_divisions(id),
    created_by text NOT NULL REFERENCES personnel(id),
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL
);
CREATE UNIQUE INDEX sales_people_normalized_division_uq ON sales_people (normalized_name, division_id);

-- Projects

CREATE TABLE projects (
    id text PRIMARY KEY,
    customer_id text NOT NULL REFERENCES customers(id),
    owner_id text NOT NULL REFERENCES personnel(id),
    sales_person_id text REFERENCES sales_people(id),
    sales_division_id text REFERENCES sales_divisions(id),
    deal_value bigint NOT NULL DEFAULT 0,
    bant_budget bigint NOT NULL DEFAULT 0,
    bant_authority bigint NOT NULL DEFAULT 0,
    bant_need bigint NOT NULL DEFAULT 0,
    bant_timeline bigint NOT NULL DEFAULT 0,
    poc_start text,
    poc_end text,
    notes text,
    current_stage text,
    is_closed boolean NOT NULL DEFAULT false,
    created_by text NOT NULL REFERENCES personnel(id),
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    deleted_at bigint,
    poc_result text,
    tenant_id text REFERENCES tenants(id),
    deal_currency text NOT NULL DEFAULT 'IDR',
    funnel_status text NOT NULL DEFAULT 'above_funnel',
    dropped_on text,
    deal_type text,
    target_close_month text,
    distributor text,
    deal_reg text
);
CREATE INDEX projects_owner_idx ON projects (owner_id);
CREATE INDEX projects_customer_idx ON projects (customer_id);
CREATE INDEX projects_closed_deleted_idx ON projects (is_closed, deleted_at);
CREATE INDEX projects_tenant_idx ON projects (tenant_id, is_closed, deleted_at);

CREATE TABLE project_divisions (
    project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    owner_id text NOT NULL REFERENCES personnel(id),
    joined_at bigint NOT NULL,
    joined_by text REFERENCES personnel(id),
    PRIMARY KEY (project_id, tenant_id)
);
CREATE INDEX project_divisions_tenant_idx ON project_divisions (tenant_id);
CREATE INDEX project_divisions_owner_idx ON project_divisions (owner_id);

CREATE TABLE project_products (
    project_id text NOT NULL REFERENCES projects(id),
    product_id text NOT NULL REFERENCES products(id),
    tenant_id text REFERENCES tenants(id),
    PRIMARY KEY (project_id, product_id)
);
CREATE INDEX project_products_product_idx ON project_products (product_id);
CREATE INDEX project_products_tenant_idx ON project_products (tenant_id);

CREATE TABLE project_stages (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES projects(id),
    stage text NOT NULL,
    date text NOT NULL,
    created_by text NOT NULL REFERENCES personnel(id),
    created_at bigint NOT NULL,
    tenant_id text REFERENCES tenants(id)
);
CREATE UNIQUE INDEX project_stages_project_stage_uq ON project_stages (project_id, stage);
CREATE INDEX project_stages_project_idx ON project_stages (project_id);
CREATE INDEX project_stages_stage_date_idx ON project_stages (stage, date);
CREATE UNIQUE INDEX project_stages_one_close_uq ON project_stages (project_id)
    WHERE stage IN ('close_won', 'close_lost');
CREATE INDEX project_stages_tenant_idx ON project_stages (tenant_id, stage, date);

CREATE TABLE project_comments (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES projects(id),
    author_personnel_id text NOT NULL REFERENCES personnel(id),
    body text NOT NULL,
    mentions_json text NOT NULL DEFAULT '[]',
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    deleted_at bigint
);
CREATE INDEX project_comments_project_idx ON project_comments (project_id, created_at);

CREATE TABLE project_attachments (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES projects(id),
    uploader_personnel_id text NOT NULL REFERENCES personnel(id),
    file_name text NOT NULL,
    content_type text NOT NULL,
    size bigint NOT NULL,
    storage_key text NOT NULL,
    created_at bigint NOT NULL,
    deleted_at bigint
);
CREATE UNIQUE INDEX project_attachments_storage_key_unique ON project_attachments (storage_key);
CREATE INDEX project_attachments_project_idx ON project_attachments (project_id, created_at);

-- 0021: only the originating division follows the project's owner.
CREATE FUNCTION sync_project_origin() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO project_divisions (project_id, tenant_id, owner_id, joined_at, joined_by)
        VALUES (NEW.id, NEW.tenant_id, NEW.owner_id, NEW.created_at, NEW.created_by)
        ON CONFLICT (project_id, tenant_id) DO NOTHING;
    ELSE
        UPDATE project_divisions
        SET owner_id = NEW.owner_id
        WHERE project_id = NEW.id AND tenant_id = NEW.tenant_id;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER project_divisions_origin_insert
    AFTER INSERT ON projects
    FOR EACH ROW WHEN (NEW.tenant_id IS NOT NULL)
    EXECUTE FUNCTION sync_project_origin();

CREATE TRIGGER project_divisions_origin_owner
    AFTER UPDATE OF owner_id ON projects
    FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id)
    EXECUTE FUNCTION sync_project_origin();

-- Activity and certification

CREATE TABLE activity_types (
    id text PRIMARY KEY,
    name text NOT NULL,
    normalized_name text NOT NULL,
    created_by text REFERENCES personnel(id),
    created_at bigint NOT NULL
);
CREATE UNIQUE INDEX activity_types_normalized_name_unique ON activity_types (normalized_name);

CREATE TABLE activities (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    project_id text REFERENCES projects(id),
    type text NOT NULL,
    date text NOT NULL,
    summary text NOT NULL,
    source text NOT NULL,
    created_by text NOT NULL REFERENCES personnel(id),
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    tenant_id text REFERENCES tenants(id)
);
CREATE INDEX activities_personnel_date_idx ON activities (personnel_id, date);
CREATE INDEX activities_project_date_idx ON activities (project_id, date);
CREATE INDEX activities_tenant_date_idx ON activities (tenant_id, date);

CREATE TABLE evidence (
    id text PRIMARY KEY,
    activity_id text REFERENCES activities(id),
    project_id text REFERENCES projects(id),
    kind text NOT NULL,
    gmail_message_id_header text,
    gmail_id text,
    event_id text,
    calendar_id text,
    url text,
    from_addr text,
    subject text,
    occurred_at bigint,
    snippet text,
    source_mailbox text,
    created_by text NOT NULL REFERENCES personnel(id),
    created_at bigint NOT NULL,
    tenant_id text REFERENCES tenants(id)
);
CREATE INDEX evidence_activity_idx ON evidence (activity_id);
CREATE INDEX evidence_project_idx ON evidence (project_id);
CREATE INDEX evidence_tenant_idx ON evidence (tenant_id);

CREATE TABLE certifications (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    issuer text NOT NULL,
    product_id text REFERENCES products(id),
    name text NOT NULL,
    kind text NOT NULL,
    status text NOT NULL,
    date text NOT NULL,
    expiry text,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL
);
CREATE INDEX certifications_personnel_idx ON certifications (personnel_id);
CREATE INDEX certifications_expiry_idx ON certifications (expiry);

-- Chat and feedback

CREATE TABLE chat_threads (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    title text NOT NULL,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL
);
CREATE INDEX chat_threads_personnel_updated_idx ON chat_threads (personnel_id, updated_at);

CREATE TABLE chat_messages (
    id text PRIMARY KEY,
    thread_id text NOT NULL REFERENCES chat_threads(id),
    role text NOT NULL,
    parts_json text NOT NULL,
    created_at bigint NOT NULL
);
CREATE INDEX chat_messages_thread_created_idx ON chat_messages (thread_id, created_at);

CREATE TABLE ai_usage (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    thread_id text NOT NULL,
    model text NOT NULL,
    input_tokens bigint NOT NULL,
    output_tokens bigint NOT NULL,
    cost_usd double precision NOT NULL,
    at bigint NOT NULL
);
CREATE INDEX ai_usage_personnel_at_idx ON ai_usage (personnel_id, at);

CREATE TABLE suggestions (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    title text NOT NULL,
    body text NOT NULL,
    status text NOT NULL DEFAULT 'new',
    status_updated_by text REFERENCES personnel(id),
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    implemented_version text,
    sender_tenants_json text
);
CREATE INDEX suggestions_status_created_idx ON suggestions (status, created_at);

-- Import and saved views

CREATE TABLE import_batches (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    from_date text NOT NULL,
    to_date text NOT NULL,
    sources text NOT NULL,
    item_count bigint NOT NULL DEFAULT 0,
    created_at bigint NOT NULL
);
CREATE INDEX import_batches_personnel_idx ON import_batches (personnel_id);

CREATE TABLE import_candidates (
    id text PRIMARY KEY,
    batch_id text NOT NULL REFERENCES import_batches(id),
    personnel_id text NOT NULL REFERENCES personnel(id),
    source_kind text NOT NULL,
    source_id text NOT NULL,
    source_title text NOT NULL,
    source_date text NOT NULL,
    source_from text,
    source_link text,
    target text NOT NULL,
    confidence bigint NOT NULL DEFAULT 0,
    fields_json text NOT NULL,
    match_kind text,
    match_id text,
    match_label text,
    status text NOT NULL DEFAULT 'pending',
    result_id text,
    error text,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL
);
CREATE UNIQUE INDEX import_candidates_source_uq ON import_candidates (personnel_id, source_kind, source_id);
CREATE INDEX import_candidates_batch_idx ON import_candidates (batch_id);

CREATE TABLE import_ignores (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    kind text NOT NULL,
    value text NOT NULL,
    created_at bigint NOT NULL
);
CREATE UNIQUE INDEX import_ignores_uq ON import_ignores (personnel_id, kind, value);

CREATE TABLE saved_views (
    id text PRIMARY KEY,
    personnel_id text NOT NULL REFERENCES personnel(id),
    page text NOT NULL,
    name text NOT NULL,
    state_json text NOT NULL,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL
);
CREATE UNIQUE INDEX saved_views_owner_page_name_uq ON saved_views (personnel_id, page, name);

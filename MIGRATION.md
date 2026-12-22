# RADAR development and migration

The active backend is the Axum service in `backend/`. The frontend is unchanged apart from its HTTP client. The Hono reference at `5f3aad8` is retained in `worker/` with `migrations/` and test-only bindings in `test/wrangler.jsonc`. The original import scripts remain historical D1 utilities. Do not run them against PostgreSQL.

## Run from the repository root

Use Docker Compose, Node.js 24 and npm. Use a fresh local Compose project with
no production credentials. The Rust stable image compiles the API on first boot.

```sh
npm ci
docker compose up -d db api
docker compose logs -f api
```

Once Cargo starts `target/debug/radar`, exit the log viewer with Ctrl+C and run
`npm run dev`. Open [RADAR](http://localhost:5173) and check
[API health](http://localhost:5173/api/health). The API and PostgreSQL bind to
loopback ports 3100 and 55432. SQLx applies pending migrations at startup.
Migrations 0009 and 0010 change `product_targets` and `projects` and have no down script.
Back up first: `pg_dump -Fc "$DATABASE_URL" -f before-0009.dump`.
Use `docker compose restart api` after Rust changes and `docker compose up -d api`
after environment changes. `docker compose down` preserves the database volume.

### Notifications and scheduled jobs

Migration `0011_notifications.sql` adds `job_runs`, `notifications`, `reminders`,
`notification_preferences` and the SQL function `radar_due`. It only adds
objects, so no existing data changes.

These endpoints exist only in the Rust API, not in the Hono reference:

- `GET /api/notifications` (`tab` = `inbox`, `unread` or `snoozed`; `before` cursor)
- `GET /api/notifications/count`
- `POST /api/notifications/read` (`{"ids":[...]}` or `{"all":true}`)
- `POST /api/notifications/{id}/snooze` (`{"days":0|1|3|7}`)
- `GET` and `PUT /api/notifications/preferences`
- `GET` and `PATCH /api/automation`, `POST /api/automation/run` (admins only)

Migration `0012_suggestions.sql` adds `projects.renewed_from` and `suggestion_dismissals`, and
replaces `radar_due`. Also Rust-only:

- `GET /api/projects/{id}/suggestions` (open suggestions, a renewal draft, linked deals)
- `PUT /api/projects/{id}/suggestions/{renewal|next_stage}` (`{"dismissed":true|false}`)
- `POST /api/projects` accepts `renewal_of`, the Close Won deal the new one continues

Migration `0013_nightly_google_scan.sql` adds `google_autoscan`, one row per person who
switched the nightly Google scan on. Also Rust-only:

- `GET` and `PUT /api/google-import/auto` (`{"enabled":true|false}`, always the caller's own account)
- `PATCH /api/automation` accepts `autoscan_daily_usd`, the AI cost limit for everyone together

The API process runs the daily check and the weekly summary itself. Each run is
claimed in `job_runs`, so restarts and a second instance do not repeat it.
`RADAR_JOBS=off` disables the schedule; admins can still start a job by hand.

### Offline staff session

In PowerShell, run this only against the disposable development database.

```powershell
Get-Content backend/local-session.sql | docker compose exec -T db psql -U radar -d radar -qAt
```

In browser developer tools for localhost, add a cookie named `radar_session`
with the returned value and path `/`. Reload the page. Treat the value as a secret.
The script creates a synthetic staff member, a one-hour session and placeholder
scope metadata. It cannot read Google data. Sign out to invalidate the session.

### Optional integration setup

For a dedicated Google test client, set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
and a random `BETTER_AUTH_SECRET` of at least 32 bytes before starting Compose.
Register `http://localhost:5173/api/auth/callback/google` and provision an active
allowlisted test account in `personnel` with a team membership. The verified
Workspace domain must be `berca.co.id`. Connect read-only Gmail and Calendar
separately in the profile. For configured AI providers use a distinct random
`AI_PROVIDER_SECRET` of at least 32 bytes. `OPENROUTER_API_KEY` is optional.
Keep secrets out of Git. Automated tests use local stand-ins for upstream APIs.

Copy `.env.example` to `.env` for optional integrations. Do not reuse the development database password. For a different local API port set `RADAR_API_PORT` in Compose and export the matching `RADAR_API_URL` before launching Vite. Set `RADAR_DB_PORT` to override the host database port. The release API image builds from the repository root with `docker build -f backend/Dockerfile -t radar-api .`. It requires `DATABASE_URL` and the configured public `RADAR_ORIGIN`. Serve the built SPA and proxy `/api` on the same origin.

## Verification

```sh
docker compose run --rm api cargo test --locked
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:parity
```

Stop the Vite dev server before the parity run. Ports 5173 and 31983 must be free. The runner uses disposable containers in the separate `radar-parity` Compose project. The test-only server starts explicitly with the ignored `differential_server` harness. Its fixture endpoints cannot be compiled into the application binary. Run Rust tests only with a disposable PostgreSQL role that can create test databases. For native Rust development run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo audit` and `cargo build --release --locked` from `backend/`. Use stable Rust with Clippy, rustfmt and cargo-audit installed.

### Audit checklist

- [x] **H1–H2** Validate all import cells and resolve targets before mutation. Preserve row-level business errors with savepoints. Roll back every write on an unexpected failure. Cover malformed input, a create followed by an unmatched update, rollback, ISO dates and IDR formatting in `backend/src/projects/import/tests.rs`.
- [x] **H3–H4** Use [PKCE S256](https://www.rfc-editor.org/rfc/rfc7636#section-4.2) for login and linking. Test one-use state, missing and rejected verifiers. Serialize product edits with membership changes using a [transaction advisory lock](https://www.postgresql.org/docs/17/explicit-locking.html#ADVISORY-LOCKS). A concurrent attempt to deactivate the last two assignments leaves one active.
- [x] **M1 and L1** Validate filters, saved names, UUIDs and nonempty writes after authentication. Check successful leave status, attachment bytes and headers, nullable Google defaults, previews and error codes in the differential suite. Temporary user grants and recovery text are addressed below.
- [x] **M2 and M5** Require structured classification, test malformed proposals, enforce Workspace budgets and reuse tokens within a turn. Log unreadable provider IDs without key material. Check failover and approval replay with loopback fixtures.
- [x] **M3** Batch import lookups in six queries, resolve organization-wide read scope in PostgreSQL, cap cumulative AI response bytes at 8 MiB and limit simultaneous buffered attachment transfers to eight. File size stays at 10 MiB. The suite measures a 500-row preview and four concurrent 1 MiB upload/download/delete cycles. These are local smoke checks.
- [x] **M4** Rebuild the D1 reference in memory, compare application column names and check the applied SQLx versions. Original personnel grants are optional. Test missing attachment content, byte-for-byte recovery and deletion, encrypted grant renewal and session creation. There is no production dataset to transfer.

### Evidence and limits

[The checked-in matrix](docs/route-parity.csv) records 104 protected method/path pairs. Actors `o`, `x` and `a` denote owner staff, partner staff and global admin. The primary pass uses 108 pairs, including repeat operations and two selected teams. It calls Hono with Miniflare D1/R2 and Axum with PostgreSQL. It checks normalized bodies and statuses, ignoring generated UUIDs and clock values. History must be newest first on each side. Events within one operation can have equal timestamps and different random tie-breakers. Chat compares the stream header, text and finish event. A second pass checks staff status and error codes using missing IDs or empty input, and checks anonymous Rust denials. Validation wording and field-level messages can differ. Health and auth are separate. Vitest covers frontend, shared and legacy code. Only the Rust tests, paired suite and browser run exercise Axum.

Intentional differences include monthly Hoshin Plan targets and the planning rate (the pair suite compares the quarterly fields), the Rust-only endpoints for the Hoshin Plan, the Funnel charts, the dashboards and the nightly Google scan (`GET`/`PUT /api/google-import/auto`, only for the signed-in person; the `autoscan_daily_usd` field of `/api/automation`) (covered by the Rust tests), the `target_summary` AI tool, brand-aware product matching, an owner filter that also finds deals shared with that owner's team, PostgreSQL backup guidance in tenant deletion previews, optional initial personnel, fresh cookie sessions, reconsent for encrypted Google grants, and Jakarta midnight epoch boundaries for Gmail searches ([Google guidance](https://developers.google.com/workspace/gmail/api/guides/filtering)). The Rust API rejects invalid import structures before writes and prevents concurrent loss of the last staff assignment. It exposes the auth operations used by React and keeps direct token endpoints inaccessible.

No provider credentials are required by the suite. Model discovery, provider connectivity, SSE chat, Google OAuth, Workspace reads and classification use test fixtures. Before any deployment verify real consent, token refresh, permissions, provider streaming and classification with approved accounts. Provision the authorized administrator and memberships, configure TLS, persistent secrets and backups, and rehearse a restore. If a historical dataset is ever imported, transfer private object bytes with their ownership metadata and verify lengths and hashes before use. Old sessions must be invalidated and users must relink Workspace. No workflow here deploys the application or updates the separate preview.

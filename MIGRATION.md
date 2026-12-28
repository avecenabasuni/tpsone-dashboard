# RADAR development and migration

The active backend is the Axum service in `backend/`. The frontend is unchanged apart from its HTTP client. The Hono reference at `5f3aad8` is retained in `worker/` with `migrations/` and test-only bindings in `test/wrangler.jsonc`. The original import scripts remain historical D1 utilities. Do not run them against PostgreSQL.

## Run from the repository root

Use Docker Compose, Node.js 24 and npm. Use a fresh local Compose project with
no production application credentials. The Rust stable image compiles the API on first boot.
The API now starts with the Datadog Agent. Provision the Agent's key file once
as described in [backend tracing and OTLP application logs](docs/opentelemetry.md). For offline tests
without credentials, use the commands in the verification section below.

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

Migration `0014_email_and_backups.sql` adds `email_outbox`, `backup_runs` and two email switches in
`notification_preferences`. Also Rust-only: `POST /api/automation/test-email` (admins only).

Migration `0018_next_steps.sql` adds `next_steps`, `sales_people.email` and
`project_records.created_by`, and extends `radar_due`. Also Rust-only:

- `GET` and `POST /api/projects/{id}/next-steps` (POST asks the AI for one deal)
- `GET` and `POST /api/next-steps` (the same for deals that match the Funnel filters)
- `PUT /api/next-steps/{id}` (`{"dismissed":true|false}`)
- `POST /api/next-steps/{id}/save` (turns a suggestion into a follow-up on the deal)
- `PATCH /api/sales-people/{id}` accepts `email` (admins only)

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

Copy `.env.example` to `.env` for optional integrations. Do not reuse the development database password. For a different local API port set `RADAR_API_PORT` in Compose and export the matching `RADAR_API_URL` before launching Vite. Set `RADAR_DB_PORT` to override the host database port. The release API image builds from the repository root with `docker build -f backend/Dockerfile -t radar-api .`. It requires `DATABASE_URL` and the configured public `RADAR_ORIGIN`. Serve the built SPA and proxy `/api` on the same origin. Office email and backups are optional and described below.

## Email

RADAR can send the Monday summary and important reminders (overdue target close,
licence, renewal or certification at 30 days or past, overdue POC, escalation) to office
addresses. Email starts disabled. An administrator can configure SMTP in
Pengaturan Ã¢â€ â€™ Administrasi Ã¢â€ â€™ Integrasi. Use a DNS hostname and STARTTLS or TLS.
Saving an active configuration checks the connection and authentication before
replacing the previous settings. Send a test message separately to verify delivery.
The API reads the latest settings on demand and the worker picks them up on the
next batch (normally within one minute). Disabling pauses delivery and preserves
the configuration. Pending messages can resume when email is enabled again.

Migration 0023 stores the configuration encrypted using a dedicated HKDF context
derived from `BETTER_AUTH_SECRET`. Preserve this secret when restoring a backup.
Re-enter the password after changing host, port, security mode or username.
Removing the username removes authentication. Only administrators may view or
test settings. The API never returns the password.

Alternatively set these variables on the API container. A nonempty host overrides
the entire database configuration and locks editing. Removing the override and
recreating the API restores the saved configuration, including its enabled state.

| Variable                                 | Meaning                                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `RADAR_SMTP_HOST`                        | SMTP server. Empty uses saved settings.                                                                                        |
| `RADAR_SMTP_PORT`                        | Default 587.                                                                                                               |
| `RADAR_SMTP_SECURITY`                    | `starttls` (default), `tls`, or `none`. `none` is accepted only for `localhost`, `127.0.0.1`, `::1`, `mail` and `mailpit`. |
| `RADAR_SMTP_USER`, `RADAR_SMTP_PASSWORD` | Both or neither.                                                                                                           |
| `RADAR_MAIL_FROM`                        | Sender, for example `RADAR <radar@example.invalid>`. Required with a host.                                                 |
| `RADAR_ORIGIN`                           | Public address of the application, used in the links. Required with a host other than a local test server.                 |

The server refuses to start when the setup is half finished and says which
variable is wrong. Certificates are checked against the public roots built into
the binary (webpki-roots), so a mail server with a private certificate authority
is not accepted.

After changing environment variables, recreate the API container. As an administrator call
`POST /api/automation/test-email` (the button on the automation settings page).
The message goes to your own address. `GET /api/automation` shows how many
messages are queued, how many failed in the last seven days and when the last
one went out.

Behaviour: only active people with an address in the sign-in domain get mail,
and each person can switch the summary and the reminders off. Reminders are
queued on weekdays from 07:10 Jakarta, the summary after the Monday job. At most
20 messages go out per minute, with three attempts (after 5 and 30 minutes);
a permanent refusal is not retried. A message waiting for two days counts as
failed and its items go into the next reminder email. The queue stores no address or text: the message is built when it is
sent, so resolved items and lost access are respected. Email needs the scheduled
jobs (`RADAR_JOBS` not `off`); only the test message works without them. A
summary created while email was off is not mailed afterwards.

To try it locally, run `axllent/mailpit` on the Compose network under the name
`mailpit`, with `RADAR_SMTP_HOST=mailpit`, `RADAR_SMTP_PORT=1025` and
`RADAR_SMTP_SECURITY=none`.

## Backup dan restore

**The backup files contain customer data, personal data and encrypted Google
grants and AI provider keys.** Sign-in sessions are left out. Keep them on another disk or
machine, limit who can read them, and keep `BETTER_AUTH_SECRET` and
`AI_PROVIDER_SECRET` separately (a password manager, not the backup folder).
Without the same secrets the grants and keys in a restored database cannot be
read.

### Setup

Set `RADAR_BACKUP_DIR` in `.env` to a folder on the host, then:

```sh
docker compose --profile backup up -d backup
docker compose --profile backup run --rm backup once   # one backup now
docker compose --profile backup logs backup
```

The service runs at `RADAR_BACKUP_HOUR` (default 1) Jakarta time, or right
after it starts if that hour has passed and there is no backup of today. Each
run writes `radar-YYYYMMDD-HHMMSS.dump` (`pg_dump -Fc`, mode 600) and a
`.sha256` file, restores the dump into the temporary database
`radar_restore_check`, compares migrations, tables and row counts with the
snapshot the dump was taken from, and drops that database. A dump that fails the
check is kept as `.unverified` until the next good run. After a good run the
newest file of each of the last 14 days and 8 weeks that have one is kept
(`RADAR_BACKUP_KEEP_DAILY`, `RADAR_BACKUP_KEEP_WEEKLY`), so an extra manual
backup replaces an earlier one of the same day. Other files in the folder are
not touched. The database user needs `CREATEDB`, the server needs room for one
extra copy of the database, and `radar_restore_check` is reserved: it is
dropped on every run.

Administrators see the state on the automation page and get a notification when
a backup fails or no good one exists for 26 hours. Nothing is reported before the
first run.

Outside Compose, run `backend/backup/backup.sh` in a `postgres:17-alpine`
container with the folder mounted at `/backups`, `RADAR_BACKUP_DIR` set to
that host folder, and `PGHOST`, `PGUSER`, `PGPASSWORD` and `PGDATABASE`
for the application database. The API must have applied its migrations.

### Restore

1. Stop everything that writes: `docker compose stop api` and
   `docker compose --profile backup stop backup`.
2. Open a shell with the backup folder and the database connection:
   `docker compose --profile backup run --rm --entrypoint sh backup`.
3. Choose a file and check it: `cd /backups`, then
   `sha256sum -c radar-YYYYMMDD-HHMMSS.dump.sha256`.
4. Restore next to the current database:

   ```sh
   createdb radar_restored
   pg_restore --exit-on-error --no-owner -d radar_restored radar-YYYYMMDD-HHMMSS.dump
   ```

5. Swap the names, so the old data stays available:

   ```sh
   psql -d postgres -c 'alter database radar rename to radar_before_restore' \
     -c 'alter database radar_restored rename to radar'
   ```

6. Switch the nightly Google scan off, because the file may bring back a switch
   that someone turned off since: `psql -d radar -c 'delete from google_autoscan'`.
   Then `exit`. People who want it switch it on again.
7. Start the API with the same `BETTER_AUTH_SECRET` and `AI_PROVIDER_SECRET`:
   `docker compose up -d api`. Everyone signs in again, because the file holds no
   sessions. Check recent data. Reminders and emails sent after the backup was
   taken can be sent a second time.
8. Start the backup service again and run one backup with `once`. When you are
   sure, drop `radar_before_restore`.

## Verification

```sh
docker compose up -d --wait db
docker compose run --rm --no-deps api cargo test --locked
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

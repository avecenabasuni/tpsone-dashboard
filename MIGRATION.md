# RADAR local migration

The reference is `origin/main` at `5f3aad8`. Keep `worker/`, the D1 migrations and
the Worker tests available for comparison. The default Vite dev server forwards
`/api` to Axum. Set `RADAR_REFERENCE=1` only to run the original Worker locally.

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
Use `docker compose restart api` after Rust changes and `docker compose up -d api`
after environment changes. `docker compose down` preserves the database volume.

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

## Verification

```sh
docker compose exec -T api cargo test --locked
npm run typecheck
npm run lint
npm run build
npm test
```

SQLx creates isolated test databases using the local Compose role. Vitest runs
the original Worker, shared logic and frontend tests. The report tests in both
suites compare the same JSON fixture, including a shared project, currency
totals, weekly activity and certification expiry. The 104-route inventory checks
method registration separately from the behavioral tests.

Local verification on the migration branch passed 26 Rust tests, 1,329 Vitest
tests and the additional Worker report comparison. Playwright loaded the two
dashboards, funnel, activities, certifications, Google import and settings without
failed API requests. A synthetic activity survived a reload. React still reports
a script-tag warning in development. The UI was left unchanged.

## Checklist and remaining compatibility work

- [x] Port the HTTP routes to a single Axum service with SQLx, session and tenant checks.
- [x] Consolidate 31 D1 migrations into a PostgreSQL baseline and reference rows.
  The original personnel grants in `backend/migrations/optional/` are manual only.
- [x] Replace Hono RPC in React with typed fetch calls, retaining the existing UI.
- [x] Exercise local CRUD, tenant isolation, reports, uploads and downloads, OAuth,
  Workspace reads, AI streaming, failover and approval replay protection.
- [ ] Verify the remaining payloads, validation messages, audit details and ordering
  across roles against the Worker. Route coverage alone cannot establish full parity.
- [ ] Validate real provider behavior with approved test accounts. The migration
  covers the auth endpoints used by React. Other Better Auth endpoints and old
  signed sessions are unsupported. Users must sign in and reconnect Google because
  the session cookie and Google token encryption format changed.
- [ ] Historical D1 records and R2 objects have not been transferred. New attachment
  bytes live in PostgreSQL alongside their metadata. No production cutover is included.

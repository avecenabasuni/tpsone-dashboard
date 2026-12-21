# RADAR project intelligence

Experimental feature branch `feat/project-intelligence`. PostgreSQL is authoritative. There is no outbound WhatsApp client. No real account, gateway, Google grant, or AI endpoint is needed for the synthetic workflow.

## Local run

Use Node 24 and Docker Compose. Use an isolated development database. SQLx applies migrations automatically when the API starts. Keep the secrets in untracked local configuration or inject them from a secret manager.

```powershell
npm ci
$env:RADAR_WHATSAPP = "mock"
$env:RADAR_INTELLIGENCE_PROVIDER = ""
docker compose up -d db api
docker compose logs -f api
# After the server starts, stop following the log and run Vite
npm run dev
```

Open [RADAR locally](http://localhost:5173/google-import). The [existing offline staff fixture](../MIGRATION.md#offline-staff-session) can use manual proposals and project activities. Only a global administrator can configure groups. For a credential-free admin workflow use the router fixture below. It provisions synthetic staff, administrator, project, tenant and Google candidate records, runs the real handlers and worker against PostgreSQL, and requires no changes to your account.

```powershell
docker compose run --rm --no-deps -d --name radar-pi-db -e POSTGRES_DB=radar_pi -e PGDATA=/tmp/pgdata db
# Wait for pg_isready to report accepting connections
docker exec radar-pi-db pg_isready -U radar -d radar_pi
docker compose run --rm --no-deps -e DATABASE_URL=postgres://radar:radar_local@radar-pi-db/radar_pi -e RADAR_WHATSAPP=mock -e RADAR_INTELLIGENCE_PROVIDER= api cargo test --locked -- review_integrity intelligence_flow::stale_google_and_manual intelligence_flow::controls_and_mock
docker compose run --rm --no-deps -e DATABASE_URL=postgres://radar:radar_local@radar-pi-db/radar_pi -e RADAR_WHATSAPP=off api cargo test --locked controls_and_mock
docker stop radar-pi-db
```

For an interactive rehearsal with an authorized **development admin**, choose one tenant with a synthetic project. Open **Update Inbox → WhatsApp**, enable it, map `123@g.us` to the project, choose the group in the import panel and click **Isi contoh simulasi**. Review the JSON, check permission and submit. After the queue drains, refresh **Usulan**. Review the cited messages, edit a deadline, accept a blocker, then open the project's operational tab. Exercise conflicts by drafting a stage, changing the deal's funnel in another tab and then approving the old proposal. Review the new state and rebase explicitly before approving again. Mock events write real drafts in the selected development database.

An export can contain 1–100 approved messages. Paste only a permitted excerpt. Convert one-line day-first 24-hour WIB text locally, then remove personal or unrelated rows before submitting. Supported examples include `19/12/26, 11:00 - Local: Blocker: Missing device` and `[19/12/2026, 11.00.00] Local: Blocker: Missing device`. For other formats provide a normalized JSON array. Use stable source IDs when available.

```json
[{"id":"demo-42","sender":"Local","body":"Action: Send agenda","occurred_at":1797652800000}]
```

## Reviewing conflicting updates

Apply [migration 0007](../backend/migrations/0007_review_integrity.sql) after 0006 through the existing SQLx startup workflow. The migration links existing Google events to the original personal candidate and accepted activity evidence to its activity. It retires ambiguous legacy associations, keeps applied results and flags them for reconciliation. Where older projects have funnel history but no precise decision timestamp, the last project write is a conservative initial cutoff. Legacy baselines without customer identity require fresh review. The migration does not consolidate previously duplicated business rows.

- **Google.** The candidate ID stays fixed. Changing the project or target, or skipping a candidate, retires the previous association revision and outstanding drafts. Queue publication and approval lock the candidate. Approval verifies the project, tenant, owner and association. Select **Perlu rekonsiliasi** in the status filter to find already approved results whose evidence changed. Inspect their original project before making any manual adjustment. This flag preserves history and does not undo a transaction.
- **Confirmation.** The batch editor freezes the candidate versions, associations, targets, matches and fields in the confirmation dialog. A stale submission fails for that row. Refresh and review again. Additional extraction submits the candidate version and retains the original scan baseline. A Google conflict uses the structured code `funnel_conflict`. Refresh the baseline against the displayed project revision and confirm the desired value again.
- **Commercial decisions.** Review evidence occurrence, receipt, proposal and approval separately. The server compares the earliest cited occurrence against the most recent customer, stage or funnel decision and checks the monotonic funnel revision. Google dates are interpreted from the start of the Jakarta day. A contradictory historical change requires explicit review even when it arrived today. For Won, Lost or Dropped, select **Izinkan perubahan deal tertutup** before confirming a different status. Standard stage synchronization still applies. Existing manual Funnel operations retain their original business rules.
- **Activity review.** Direct creation, linked and unlinked imports, and Inbox approvals share the same creation service. Linked evidence is persisted separately in `activity_evidence`. Unlinked Google rows retain the existing candidate result ID. Batch import reuses a single activity already linked to the exact event. For possible duplicates, review the original summary and date. Choose **Tautkan bukti** to add evidence or **Konfirmasi sebagai item berbeda** for separate work. Linking an unassigned activity to a project is explicitly labeled. For a linked Google batch conflict, make the decision in **Usulan**, then retry the batch row. In quick-add, use **Catat terpisah** only when the work is distinct.
- **Work items.** An action or blocker keeps its record ID and version across edits and resolution. Previous wording and accepted citations inform duplicate review, even after an assignee or deadline changes. Attaching evidence preserves status. **Buka kembali** reopens one selected resolved record. Creating separate work requires an explicit decision when a match exists. The server rechecks the offered matches and versions. If they changed, refresh the comparison first.
- **Inbox.** Project, source, status and kind filters run in PostgreSQL before pagination. The API accepts `project_id`, `source`, `status`, `kind`, `limit` (1–100), `offset` and `record_offset`. Proposal pages default to 50. Record history uses pages of 50. Open targets, pending counts and last write timestamps are independent of those pages. The activity list retains its existing 200-row limit and appears on the first record page.

### Synthetic corrections

Use mock mode, a disposable database and synthetic text. Submit each array separately to the same approved test group. The first submission defaults to revision zero. Replay an identical revision to check idempotency. Reusing a revision with changed text is rejected. The next example changes the message and the final one permanently withdraws that ID.

```json
[{"id":"trial-42","sender":"Test","body":"Blocker: Missing device","occurred_at":1767268800000}]
```

```json
[{"id":"trial-42","revision":1,"sender":"Test","body":"Blocker: Missing cable","occurred_at":1767268800000}]
```

```json
[{"id":"trial-42","revision":2,"withdrawn":true,"occurred_at":1767268800000}]
```

The response counts accepted, corrected, withdrawn, replayed and stale rows. Corrections and withdrawals use increasing revisions in mock mode. Superseded evidence loses its text. Pending proposals without another valid citation are dismissed. An accepted result remains intact and is flagged. Revised content goes through normal draft extraction and human review. A withdrawal creates no replacement business record.

### Verification still required

The focused tests use synthetic PostgreSQL fixtures and local rules. Before wider use, exercise overlapping reviews, worker restarts, account and team changes, large open-work lists, legacy data with several competing matches, UI flows in a browser and the full parity suite. Text similarity is a deterministic word-overlap heuristic scoped by performer, date and project for activities. It can miss paraphrases or suggest unrelated items. Similarity alone never authorizes merging. Reconciliation is a review flag. Corrections to accepted results remain manual. Security assessment and live integration validation require a separate authorized session.

## Behavior and data

- Migration [0006](../backend/migrations/0006_project_intelligence.sql) reuses the existing activities project FK, audit log, Google candidate tables and shared project ID. It adds project and candidate revisions, private source excerpts, connections, approved mappings, normalized source events, proposals, evidence links and accepted operational records. Migration 0007 performs the scoped backfill described above. Older Google proposals with an unknown funnel baseline require re-review before a different status can be applied.
- Google scans still use the existing OAuth, provider selection, classification and batch editor. A customer with multiple visible open deals requires selection. A linked activity or project commit passes through the proposal service. Project summaries become timeline entries and leave notes intact. Funnel commits require the confirmed flag and the version of each reviewed candidate. **Usulkan update project** explicitly queues further extraction from the title and short excerpt. Personal Google evidence remains accessible only to its owner within project scope. Google source dates have day precision. The integration does not continuously watch mailboxes or calendars.
- The worker leases up to 12 new events per slice using PostgreSQL row locks and `SKIP LOCKED`. It includes up to 16 messages total within 15 minutes either side of the anchor in the same tenant, project, source and conversation. It releases locks during extraction and checks the lease before publishing. Claims expire after 150 seconds. Provider failures retry with backoff and stop after three attempts. Admin retry is available for WhatsApp. A project event has a stable identity and a current revision. Older edits and repeats are ignored. Revocations leave a tombstone. Source changes withdraw pending drafts and flag accepted history without deleting business data.
- With an empty provider pin, local processing recognizes explicit labels such as `Done:`, `Action:`, `Blocker:`, `Resolved:`, `Decision:`, `Update:`, `Stage: poc` and `Funnel: commit`. Questions and some uncertain or historical statements are skipped. This is a conservative development path. For structured context extraction set `RADAR_INTELLIGENCE_PROVIDER` to the exact approved custom `id@updated_at` from the admin provider list, with a working `AI_PROVIDER_SECRET` and the provider active in the RADAR chain. A changed configuration requires a new pin. The extractor offers no mutation tools, sends only text, index, time and context flags, and never tries chat fallbacks. It requires a verbatim quote and source index. Assignees and ISO deadlines must occur in the quote. Internal IDs cannot be chosen by the model. All material claims remain drafts.
- Scope checks require the selected source tenant and a visible project division. Approval also requires edit authority. A project lock serializes acceptance. Triggers track changes to funnel status and the technical stage set, including date changes and changes subsequently reversed. Inline, Kanban, bulk and assistant actions invalidate outstanding proposals through these same counters. Existing chat stage approvals carry a server-side baseline. A repeated value is a no-op. A stale target requires review. Accepted mutations, source attribution and audit entries commit together. Assisted changes to ownership, deal amount, closing month and deletion are deliberately unavailable. Those remain existing manual operations under RADAR permissions.
- Deduplication checks source identities, current and prior wording and scoped business records. Similar wording can trigger a review even after an owner or deadline changes. Reviewers can edit open work, resolve or reopen it and select an existing item for a proposed resolution. Action owners are descriptive text, never a personnel grant. An approved activity is attributed to the reviewer and uses the selected type or the meeting default. Records and project activities drive operational health separately from commercial status. A deliberate division split carries that team's records to its own copy, revokes group mappings and flags pending work.
- The hourly cleanup redacts event text, senders, additional Google excerpts, extraction snapshots and unaccepted draft content after 30 days in batches of 2,000. Admin purge applies immediately to WhatsApp within one tenant. Accepted business records, audit history, deduplication identifiers, approval metadata and existing Google import history have independent lifetimes. Restrict database and backup access accordingly. Disabling pauses ingestion and processing. Disconnect also revokes group approvals. Neither operation logs the device out of the external gateway.

## Pilot boundary

[Meta's official Groups API](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups) describes Official Business Account eligibility, invite-based groups and an eight-participant limit at review time. Check eligibility and group fit before selecting it. [WAHA Core](https://github.com/devlikeapro/waha) is an unofficial WhatsApp Web gateway, with an Apache-2.0 repository license. Treat its terms, account restriction risk, protocol changes, session compromise, missing events and third-party dependencies as pilot risks. No gateway code or image is bundled.

1. Obtain company, privacy and security approval for the account, group list, members' consent, storage period and any AI data transfer. Use a dedicated company-controlled integration account restricted to the approved groups. Never pair an employee's personal device. Vet and pin the selected WAHA build and engine. Isolate its network, management API and persistent session storage. Disable unnecessary media and logs.
2. Inject `RADAR_WHATSAPP=waha`, `RADAR_WAHA_ACCOUNT` matching the signed envelope's `me.id`, `RADAR_WAHA_SESSION`, and an independent random `RADAR_WAHA_HMAC` secret of at least 32 bytes. Configure the same secret in [WAHA webhooks](https://waha.devlike.pro/docs/how-to/events/). Recreate the API container. Enable the tenant and explicitly approve every group again. Mappings are bound to the account and session. Multiple groups may share a project. One group cannot route to multiple deals.
3. Route only signed POSTs to `/api/webhooks/waha` over private TLS. Subscribe to `message`, `message.edited`, `message.revoked` and `session.status`. Preserve raw bytes and SHA-512 HMAC headers. Enforce a gateway allowlist and edge limits. RADAR limits bodies to 128 KiB and the process to 300 requests per minute. Synchronize clocks for the five-minute envelope window. Validate the engine's serialized group IDs, account ID, timestamps, edit/revoke keys and retry behavior before connecting any real group.
4. Monitor last reported gateway state, queue, errors and coverage gaps. Missing notifications cannot prove continuity. Reconcile gaps manually against approved exports. If withdrawing access, disconnect in RADAR, remove the webhook and revoke the linked session in the gateway. Purge evidence separately if required.

## Technology review and backlog

[Apalis](https://github.com/apalis-dev/apalis) and [apalis-postgres](https://github.com/apalis-dev/apalis-postgres/blob/main/Cargo.toml) are MIT licensed and the inspected PostgreSQL adapter uses SQLx 0.9. Reusing source events for leases avoids a second job schema and payload copies. The only new direct Rust dependency is `hmac` 0.12, already in the lockfile. No new frontend runtime or service dependency.

[Evolution API](https://github.com/evolution-foundation/evolution-api/blob/main/LICENSE) has additional license conditions and a larger integration surface. [Baileys](https://github.com/WhiskeySockets/Baileys/blob/master/package.json) declares MIT and would require maintaining a separate WhatsApp Web client. Reference projects informed the evaluation only. [ChatMind](https://github.com/TusharC19/ChatMind) and [CatchUp-Local](https://github.com/ayushshandilya-dev/CatchUp-Local) are MIT examples of task extraction and evidence validation. [LangExtract](https://github.com/google/langextract) provides Python-based grounding under Apache-2.0. [Conversation-to-action](https://github.com/martin-minghetti/conversation-to-action) targets external work tools and no reusable license was confirmed. [Threadline](https://github.com/hudera-ai/threadline/blob/main/LICENSE) demonstrates project tracking under restrictive demo terms. No code from these projects was copied.

Before a pilot or release, schedule a separate review.

- Verify real gateway delivery, account restrictions, disconnect recovery, malformed or unsupported payloads, duplicate edits, time skew and missed-event reconciliation. The importer has no automatic backfill, attachment processing or multilingual export detection.
- Exercise real Google consent and approved provider outputs. Benchmark Indonesian and English ambiguity, quotes, cross-project references, repeated requests and source-grounded deadlines. Equivalent paraphrases can form separate proposals. Identical text exports within a second can collapse. AI review remains mandatory.
- Run full regression and parity tests, browser and accessibility smoke, shared-deal splits, tenancy and authorization review, concurrent changes, queue crash recovery, retention and restore exercises, load tests and security audit. Measure the cost of returning all open resolution targets and verify distributed rate limits before larger use.
- Decide whether operations need a configurable approval matrix, richer thread grouping or additional adapters. Preserve explicit human approval for sensitive changes.
